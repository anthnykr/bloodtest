@_spi(ExperimentalCustomExecutors) @_spi(ExperimentalScheduling) import _Concurrency

@_silgen_name("preview_enqueue") private func schedule(_ id: Int32, _ milliseconds: Double)

// WASI has one thread. Let the browser run the loop, including Swift sleep
// deadlines. Only opaque job IDs cross the Wasm boundary.
private final class BrowserExecutor: MainExecutor, TaskExecutor, SchedulingExecutor {
    static let shared = BrowserExecutor()
    private static var jobs: [Int32: UnownedJob] = [:]
    private static var next: Int32 = 0

    func run() { fatalError("A browser cannot block its event loop") }
    func stop() {}
    func checkIsolated() {}

    func enqueue(_ job: consuming ExecutorJob) { submit(job, delay: 0) }
    func enqueue<C: Clock>(_ job: consuming ExecutorJob, at instant: C.Instant, tolerance: C.Duration?, clock: C) {
        guard let delay = clock.now.duration(to: instant) as? Duration else {
            fatalError("Only Swift Duration clocks are supported")
        }
        let parts = delay.components
        submit(job, delay: Double(parts.seconds) * 1000 + Double(parts.attoseconds) / 1e15)
    }
    private func submit(_ job: consuming ExecutorJob, delay: Double) {
        Self.next &+= 1
        Self.jobs[Self.next] = UnownedJob(job)
        schedule(Self.next, delay)
    }
    func resume(_ id: Int32) {
        Self.jobs.removeValue(forKey: id)?.runSynchronously(on: asUnownedSerialExecutor())
    }
}

private enum BrowserFactory: ExecutorFactory {
    static var mainExecutor: any MainExecutor { BrowserExecutor.shared }
    static var defaultExecutor: any TaskExecutor { BrowserExecutor.shared }
}

@_cdecl("preview_install_executor")
public func installExecutor() { _createExecutors(factory: BrowserFactory.self) }

@_cdecl("preview_job")
public func runJob(_ id: Int32) { BrowserExecutor.shared.resume(id) }
