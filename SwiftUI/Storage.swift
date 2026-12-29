import Foundation

@_silgen_name("preview_storage_get") private func storageGet(_ key: UnsafePointer<UInt8>?, _ length: Int) -> Int
@_silgen_name("preview_storage_set") private func storageSet(_ key: UnsafePointer<UInt8>?, _ length: Int,
    _ bytes: UnsafeRawPointer?, _ count: Int) -> Int32

private func readStorage(_ key: String) throws -> Data? {
    var key = key
    let count = key.withUTF8 { storageGet($0.baseAddress, $0.count) }
    guard count >= 0 else { throw CocoaError(.fileReadUnknown) }
    return count == 0 ? nil : serviceData(0, count: count)
}

private func writeStorage(_ key: String, _ data: Data) throws {
    var key = key
    let saved = key.withUTF8 { name in
        data.withUnsafeBytes { storageSet(name.baseAddress, name.count, $0.baseAddress, $0.count) }
    }
    if saved == 0 { throw CocoaError(.fileWriteUnknown) }
}

// A more specific result type selects the browser implementation without
// declaring a second UserDefaults type alongside Foundation's WASI version.
extension UserDefaults {
    public static var standard: BrowserDefaults { BrowserDefaults.shared }
}

public final class BrowserDefaults: UserDefaults {
    fileprivate static let shared = BrowserDefaults()
    private var registered: [String: Any] = [:]

    private func values() throws -> [String: Any] {
        guard let stored = try readStorage("defaults") else { return [:] }
        guard let data = Data(base64Encoded: stored),
              let values = try PropertyListSerialization.propertyList(from: data, format: nil) as? [String: Any]
        else { throw CocoaError(.fileReadCorruptFile) }
        return values
    }

    public override func object(forKey key: String) -> Any? { (try? values()[key]) ?? registered[key] }
    public override func dictionaryRepresentation() -> [String: Any] {
        registered.merging((try? values()) ?? [:]) { _, value in value }
    }
    public override func register(defaults: [String: Any]) {
        registered.merge(defaults) { _, new in new }
    }
    public override func set(_ value: Any?, forKey key: String) {
        do {
            var values = try values()
            values[key] = (value as? URL)?.absoluteString ?? value
            let data = try PropertyListSerialization.data(fromPropertyList: values, format: .binary, options: 0)
            try writeStorage("defaults", data.base64EncodedData())
            saved = true
        } catch { saved = false }
    }
    public override func removeObject(forKey key: String) { set(nil as Any?, forKey: key) }
    public override func set(_ value: URL?, forKey key: String) { set(value?.absoluteString, forKey: key) }
    public override func url(forKey key: String) -> URL? { string(forKey: key).flatMap { URL(string: $0) } }
    private var saved = true
    public override func synchronize() -> Bool { saved }
}

private func storedValue<T>(_ key: String, in defaults: UserDefaults) -> T? {
    if T.self == URL.self { return defaults.url(forKey: key) as? T }
    return defaults.object(forKey: key) as? T
}

@propertyWrapper public struct AppStorage<Value> {
    public let projectedValue: Binding<Value>
    public var wrappedValue: Value {
        get { projectedValue.wrappedValue }
        nonmutating set { projectedValue.wrappedValue = newValue }
    }
    public init(wrappedValue: Value, _ key: String, store: UserDefaults? = nil) {
        let defaults = store ?? .standard
        projectedValue = Binding(get: { storedValue(key, in: defaults) ?? wrappedValue },
                                 set: { defaults.set($0, forKey: key) })
    }
    public init<T>(wrappedValue: T? = nil, _ key: String, store: UserDefaults? = nil) where Value == T? {
        let defaults = store ?? .standard
        projectedValue = Binding(get: { storedValue(key, in: defaults) ?? wrappedValue },
                                 set: { defaults.set($0, forKey: key) })
    }
    public init(wrappedValue: Value, _ key: String, store: UserDefaults? = nil) where Value: RawRepresentable {
        let defaults = store ?? .standard
        projectedValue = Binding(get: {
            guard let raw = defaults.object(forKey: key) as? Value.RawValue else { return wrappedValue }
            return Value(rawValue: raw) ?? wrappedValue
        }, set: { defaults.set($0.rawValue, forKey: key) })
    }
}

// A table is one ordered JSON array. Re-read before each operation so other
// instances and restored snapshots are visible without a separate context.
public struct RecordStore<Record: Codable & Identifiable> {
    private let key: String
    public init(_ name: String) { key = "table:" + name }

    private func records() throws -> [Record] {
        guard let data = try readStorage(key) else { return [] }
        return try JSONDecoder().decode([Record].self, from: data)
    }
    public func record(id: Record.ID) throws -> Record? { try records().first { $0.id == id } }
    public func query(where matches: (Record) -> Bool = { _ in true },
                      sortedBy order: ((Record, Record) -> Bool)? = nil, limit: Int? = nil) throws -> [Record] {
        var values = try records().filter(matches)
        if let order { values.sort(by: order) }
        if let limit { return Array(values.prefix(max(0, limit))) }
        return values
    }
    public func upsert(_ record: Record) throws {
        var values = try records()
        if let index = values.firstIndex(where: { $0.id == record.id }) { values[index] = record }
        else { values.append(record) }
        try writeStorage(key, JSONEncoder().encode(values))
    }
    @discardableResult public func delete(id: Record.ID) throws -> Bool {
        var values = try records()
        guard let index = values.firstIndex(where: { $0.id == id }) else { return false }
        values.remove(at: index)
        try writeStorage(key, JSONEncoder().encode(values))
        return true
    }
}
