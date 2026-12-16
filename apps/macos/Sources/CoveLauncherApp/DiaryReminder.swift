import AppKit
import UserNotifications

// Only the standalone diary launcher exposes this menu. Browser apps do not
// receive notification privileges or any way to schedule alerts.
@MainActor
enum DiaryReminder {
    static let identifier = "morsel.daily.review"

    static func request(at date: Date) -> UNNotificationRequest {
        let content = UNMutableNotificationContent()
        content.title = "Morsel"
        content.body = "Take a moment to review your day."
        let time = Calendar.current.dateComponents([.hour, .minute], from: date)
        return UNNotificationRequest(identifier: identifier, content: content,
            trigger: UNCalendarNotificationTrigger(dateMatching: time, repeats: true))
    }

    static func configure() async {
        let center = UNUserNotificationCenter.current()
        let pending = await center.pendingNotificationRequests()
        let previous = pending.first { $0.identifier == identifier }?.trigger as? UNCalendarNotificationTrigger
        let picker = NSDatePicker()
        picker.datePickerStyle = .textFieldAndStepper
        picker.datePickerElements = [.hourMinute]
        picker.dateValue = previous?.nextTriggerDate() ??
            Calendar.current.date(bySettingHour: 19, minute: 0, second: 0, of: Date()) ?? Date()
        picker.sizeToFit()
        let alert = NSAlert()
        alert.messageText = previous == nil ? "Daily reminder is off" : "Daily reminder is on"
        alert.informativeText = "This Mac alert repeats even when Morsel is closed or you have already logged a meal. It is separate from the diary reminder."
        alert.accessoryView = picker
        alert.addButton(withTitle: previous == nil ? "Enable" : "Save time")
        alert.addButton(withTitle: "Cancel")
        if previous != nil { alert.addButton(withTitle: "Turn off") }
        NSApp.activate(ignoringOtherApps: true)
        switch alert.runModal() {
        case .alertThirdButtonReturn:
            center.removePendingNotificationRequests(withIdentifiers: [identifier])
            center.removeDeliveredNotifications(withIdentifiers: [identifier])
        case .alertFirstButtonReturn:
            do {
                guard try await center.requestAuthorization(options: [.alert]) else {
                    show("Allow notifications for Cove Morsel in System Settings to receive reminders.")
                    return
                }
                try await center.add(request(at: picker.dateValue))
                show("Daily reminder scheduled for " + picker.dateValue.formatted(date: .omitted, time: .shortened) + ".")
            } catch {
                show("Could not schedule a reminder. Check Notifications in System Settings.")
            }
        default: break
        }
    }

    private static func show(_ message: String) {
        let alert = NSAlert()
        alert.messageText = message
        alert.runModal()
    }
}
