import Foundation

// The WASI SDK supplies Foundation's URL, Data and URLError but not FoundationNetworking.
public struct URLRequest: Sendable {
    public var url: URL?
    public var httpMethod: String? = "GET"
    public var allHTTPHeaderFields: [String: String]?
    public var httpBody: Data?
    public var timeoutInterval: TimeInterval

    public init(url: URL, timeoutInterval: TimeInterval = 60) {
        self.url = url
        self.timeoutInterval = timeoutInterval
    }

    private func field(_ name: String) -> String {
        allHTTPHeaderFields?.keys.first { $0.lowercased() == name.lowercased() } ?? name
    }
    public func value(forHTTPHeaderField name: String) -> String? { allHTTPHeaderFields?[field(name)] }
    public mutating func setValue(_ value: String?, forHTTPHeaderField name: String) {
        let key = field(name)
        if allHTTPHeaderFields == nil { allHTTPHeaderFields = [:] }
        allHTTPHeaderFields?[key] = value
    }
    public mutating func addValue(_ value: String, forHTTPHeaderField name: String) {
        let prefix = self.value(forHTTPHeaderField: name).map { $0 + "," } ?? ""
        setValue(prefix + value, forHTTPHeaderField: name)
    }
}

public class URLResponse: @unchecked Sendable {
    public let url: URL?
    public let mimeType: String?
    public let expectedContentLength: Int64

    fileprivate init(url: URL?, headers: [String: String]) {
        self.url = url
        mimeType = headers["content-type"]?.split(separator: ";").first?.lowercased()
        expectedContentLength = headers["content-length"].flatMap(Int64.init) ?? -1
    }
}

public final class HTTPURLResponse: URLResponse, @unchecked Sendable {
    public let statusCode: Int
    private let headers: [String: String]
    public var allHeaderFields: [AnyHashable: Any] { headers }
    public func value(forHTTPHeaderField name: String) -> String? { headers[name.lowercased()] }

    fileprivate init(_ response: FetchResponse) {
        statusCode = response.status
        headers = response.headers
        super.init(url: URL(string: response.url), headers: headers)
    }
}

@_silgen_name("preview_fetch") private func fetch(_ id: Int32, _ metadata: UnsafeRawPointer?, _ size: Int,
    _ body: UnsafeRawPointer?, _ count: Int, _ timeout: Double, _ scale: Double)
@_silgen_name("preview_cancel_fetch") private func cancelFetch(_ id: Int32)
@_silgen_name("preview_release_image") private func releaseImage(_ id: Int32)
@_silgen_name("preview_service_read") func serviceRead(_ field: Int32, _ destination: UnsafeMutableRawPointer?, _ count: Int)

// The host owns both buffers only until the synchronous completion callback returns.
func serviceData(_ field: Int32, count: Int) -> Data {
    var data = Data(count: count)
    data.withUnsafeMutableBytes { serviceRead(field, $0.baseAddress, count) }
    return data
}

private struct FetchRequest: Encodable {
    let url, method: String
    let headers: [String: String]
}
private struct FetchResponse: Decodable {
    let url: String, status: Int, headers: [String: String]
}
private final class RemoteImage {
    let id: Int32
    init(_ id: Int32) { self.id = id }
    deinit { releaseImage(id) }
}
private struct Transfer {
    let data: Data, response: HTTPURLResponse, image: RemoteImage?
}

private var pendingFetches: [Int32: CheckedContinuation<Transfer, Error>] = [:]
private var nextFetch: Int32 = 0

@_cdecl("preview_service_complete")
public func completeFetch(_ id: Int32, _ error: Int, _ metadataSize: Int, _ count: Int, _ image: Int32) {
    let asset = image == 0 ? nil : RemoteImage(id)
    guard let continuation = pendingFetches.removeValue(forKey: id) else { return }
    if error != 0 {
        continuation.resume(throwing: URLError(URLError.Code(rawValue: error) ?? .unknown))
        return
    }
    do {
        let info = try JSONDecoder().decode(FetchResponse.self, from: serviceData(0, count: metadataSize))
        continuation.resume(returning: Transfer(data: serviceData(1, count: count), response: HTTPURLResponse(info), image: asset))
    } catch { continuation.resume(throwing: error) }
}

public final class URLSession: Sendable {
    public static let shared = URLSession()
    private init() {}

    public func data(from url: URL) async throws -> (Data, URLResponse) {
        try await data(for: URLRequest(url: url))
    }
    public func data(for request: URLRequest) async throws -> (Data, URLResponse) {
        let result = try await load(request)
        return (result.data, result.response)
    }

    fileprivate func load(_ request: URLRequest, imageScale: Double = 0) async throws -> Transfer {
        guard let url = request.url else { throw URLError(.badURL) }
        let metadata = try JSONEncoder().encode(FetchRequest(url: url.absoluteString, method: request.httpMethod ?? "GET",
                                                           headers: request.allHTTPHeaderFields ?? [:]))
        let body = request.httpBody ?? Data()
        nextFetch &+= 1
        let id = nextFetch
        return try await withTaskCancellationHandler {
            guard !Task.isCancelled else { throw URLError(.cancelled) }
            return try await withCheckedThrowingContinuation { continuation in
                pendingFetches[id] = continuation
                metadata.withUnsafeBytes { info in
                    body.withUnsafeBytes { bytes in
                        fetch(id, info.baseAddress, info.count, bytes.baseAddress, bytes.count, request.timeoutInterval, imageScale)
                    }
                }
            }
        } onCancel: { cancelFetch(id) }
    }
}

public enum AsyncImagePhase {
    case empty, success(Image), failure(Error)
    public var image: Image? { if case .success(let image) = self { return image }; return nil }
    public var error: Error? { if case .failure(let error) = self { return error }; return nil }
}

public struct AsyncImage<Content: View>: View {
    private struct Source: Equatable { let url: URL?, scale: CGFloat }
    private let source: Source, content: (AsyncImagePhase) -> Content
    @State private var loaded: (Source, Result<RemoteImage, Error>)?

    public init(url: URL?, scale: CGFloat = 1, @ViewBuilder content: @escaping (AsyncImagePhase) -> Content) {
        source = Source(url: url, scale: scale > 0 && scale.isFinite ? scale : 1)
        self.content = content
    }
    public init<Picture: View, Placeholder: View>(url: URL?, scale: CGFloat = 1,
        @ViewBuilder content: @escaping (Image) -> Picture, @ViewBuilder placeholder: @escaping () -> Placeholder
    ) where Content == AnyView {
        self.init(url: url, scale: scale) { phase in
            if let image = phase.image { content(image) } else { placeholder() }
        }
    }
    public init(url: URL?, scale: CGFloat = 1) where Content == AnyView {
        self.init(url: url, scale: scale) { $0 } placeholder: { Color.secondary.opacity(0.2) }
    }

    private var phase: AsyncImagePhase {
        guard let (key, result) = loaded, key == source else { return .empty }
        switch result {
        case .success(let asset): return .success(Image("\u{0}remote:\(asset.id)"))
        case .failure(let error): return .failure(error)
        }
    }
    public var body: some View {
        content(phase).task(id: source) {
            guard let url = source.url else { loaded = nil; return }
            do {
                let result = try await URLSession.shared.load(URLRequest(url: url), imageScale: Double(source.scale))
                guard let asset = result.image else { throw URLError(.cannotDecodeContentData) }
                if !Task.isCancelled { loaded = (source, .success(asset)) }
            } catch {
                if !Task.isCancelled { loaded = (source, .failure(error)) }
            }
        }
    }
}
