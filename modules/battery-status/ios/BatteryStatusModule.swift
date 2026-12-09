import ExpoModulesCore
import UIKit

/// Reads battery level, charging state and Low Power Mode using only UIKit / Foundation,
/// and emits "onChange" while JS is listening.
public class BatteryStatusModule: Module {
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("BatteryStatus")

    Events("onChange")

    // UIDevice must be touched on the main thread.
    AsyncFunction("getStatusAsync") { () -> [String: Any] in
      return Self.readStatus()
    }.runOnQueue(.main)

    OnStartObserving {
      self.startListening()
    }

    OnStopObserving {
      self.stopListening()
    }

    OnDestroy {
      self.stopListening()
    }
  }

  private static func readStatus() -> [String: Any] {
    let device = UIDevice.current
    device.isBatteryMonitoringEnabled = true
    // batteryLevel is 0.0–1.0, or -1.0 when unknown (always -1 on the Simulator)
    let level = device.batteryLevel
    let state = device.batteryState
    return [
      "level": Double(level),
      "isLowPowerMode": ProcessInfo.processInfo.isLowPowerModeEnabled,
      "isCharging": state == .charging || state == .full
    ]
  }

  private func startListening() {
    guard observers.isEmpty else { return }
    let center = NotificationCenter.default
    let names: [Notification.Name] = [
      UIDevice.batteryLevelDidChangeNotification,
      UIDevice.batteryStateDidChangeNotification,
      .NSProcessInfoPowerStateDidChange
    ]
    DispatchQueue.main.async {
      UIDevice.current.isBatteryMonitoringEnabled = true
    }
    observers = names.map { name in
      // queue: .main because the power-state notification can arrive on any thread
      center.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onChange", Self.readStatus())
      }
    }
  }

  private func stopListening() {
    observers.forEach { NotificationCenter.default.removeObserver($0) }
    observers.removeAll()
  }
}
