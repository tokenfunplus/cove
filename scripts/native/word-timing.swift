// Optional on-device companion for reviewed local.segments requests.
// Only preinstalled language assets are eligible. No download or cloud fallback.
import AVFoundation
import Foundation
import Speech

struct Interval: Codable {
    let start: Double
    var end: Double
    var text: String
}

struct Result: Codable {
    let segments: [Interval]
}

enum TimingError: Error { case unavailable, invalid }

// Match maxWordIntervals in the local service. A time range can be a single
// character, so five minutes of speech can exceed the voice activity limit.
private let maxWordIntervals = 6_000

#if compiler(>=6.2)
@available(macOS 26, *)
func languages() async -> [String] {
    guard SpeechTranscriber.isAvailable else { return [] }
    let locales = await SpeechTranscriber.installedLocales.map {
        $0.identifier.replacingOccurrences(of: "-", with: "_")
    }
    return Array(Set(locales)).sorted()
}

@available(macOS 26, *)
func recognize(_ file: URL, locale: String) async throws -> Result {
    guard await languages().contains(locale) else { throw TimingError.unavailable }
    let audio = try AVAudioFile(forReading: file)
    let duration = Double(audio.length) / audio.processingFormat.sampleRate
    guard duration.isFinite, duration > 0, duration <= 300 else { throw TimingError.invalid }
    let module = SpeechTranscriber(locale: Locale(identifier: locale), transcriptionOptions: [],
                                   reportingOptions: [], attributeOptions: [.audioTimeRange])
    let analyzer = SpeechAnalyzer(modules: [module])
    let collector = Task {
        var intervals: [Interval] = []
        for try await result in module.results {
            guard result.isFinal else { continue }
            for run in result.text.runs {
                let word = String(result.text[run.range].characters)
                guard !word.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty,
                      let range = run.audioTimeRange else {
                    // Preserve separators for drafts without inventing an audio boundary.
                    if !intervals.isEmpty && word.rangeOfCharacter(from: .alphanumerics) == nil {
                        intervals[intervals.count-1].text += word
                    }
                    continue
                }
                guard range.start.seconds.isFinite, range.end.seconds.isFinite else { continue }
                let start = max(0, range.start.seconds)
                let end = min(duration, range.end.seconds)
                guard end > start else { continue }
                if let prior = intervals.last, start < prior.end - 0.0001 || end <= prior.end {
                    // Never infer a boundary between words sharing one time range.
                    intervals[intervals.count-1].text += word
                    intervals[intervals.count-1].end = max(end, prior.end)
                } else {
                    intervals.append(Interval(start: max(start, intervals.last?.end ?? 0), end: end, text: word))
                }
                guard intervals.count <= maxWordIntervals else { throw TimingError.invalid }
            }
        }
        return Result(segments: intervals)
    }
    do {
        if let end = try await analyzer.analyzeSequence(from: audio) {
            try await analyzer.finalizeAndFinish(through: end)
        } else {
            await analyzer.cancelAndFinishNow()
        }
        return try await collector.value
    } catch {
        collector.cancel()
        await analyzer.cancelAndFinishNow()
        throw error
    }
}
#endif

@main struct WordTiming {
    static func main() async {
        #if compiler(>=6.2)
        guard #available(macOS 26, *) else { exit(1) }
        do {
            let args = CommandLine.arguments
            let data: Data
            if args.count == 2 && args[1] == "--locales" {
                data = try JSONEncoder().encode(await languages())
            } else {
                guard args.count == 3 else { throw TimingError.invalid }
                data = try await JSONEncoder().encode(recognize(URL(fileURLWithPath: args[2]), locale: args[1]))
            }
            FileHandle.standardOutput.write(data)
        } catch {
            FileHandle.standardError.write(Data("Word timing unavailable. Check the local language and audio length.\n".utf8))
            exit(1)
        }
        #else
        exit(1)
        #endif
    }
}
