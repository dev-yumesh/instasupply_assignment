package expo.modules.batterystatus

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.BatteryManager
import android.os.PowerManager
import androidx.core.content.ContextCompat
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Reads battery level, charging state and Battery Saver (low power) mode using only Android
 * platform APIs, and emits "onChange" while JS is listening.
 */
class BatteryStatusModule : Module() {
  private var receiver: BroadcastReceiver? = null

  private val context: Context
    get() = appContext.reactContext ?: throw IllegalStateException("React context is not available")

  override fun definition() = ModuleDefinition {
    Name("BatteryStatus")

    Events("onChange")

    AsyncFunction("getStatusAsync") {
      readStatus()
    }

    OnStartObserving {
      startListening()
    }

    OnStopObserving {
      stopListening()
    }

    OnDestroy {
      stopListening()
    }
  }

  private fun readStatus(): Map<String, Any> {
    val batteryManager = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
    val powerManager = context.getSystemService(Context.POWER_SERVICE) as PowerManager

    // Sticky broadcast: returns the last battery intent without registering a receiver.
    val sticky: Intent? = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))

    var percent = batteryManager.getIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY)
    if (percent !in 0..100 && sticky != null) {
      val level = sticky.getIntExtra(BatteryManager.EXTRA_LEVEL, -1)
      val scale = sticky.getIntExtra(BatteryManager.EXTRA_SCALE, -1)
      percent = if (level >= 0 && scale > 0) level * 100 / scale else -1
    }

    val status = sticky?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
    val isCharging = status == BatteryManager.BATTERY_STATUS_CHARGING ||
      status == BatteryManager.BATTERY_STATUS_FULL

    return mapOf(
      // 0.0–1.0, or -1.0 when the device can't report it (same contract as iOS)
      "level" to if (percent in 0..100) percent / 100.0 else -1.0,
      "isLowPowerMode" to powerManager.isPowerSaveMode,
      "isCharging" to isCharging
    )
  }

  private fun startListening() {
    if (receiver != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(ctx: Context?, intent: Intent?) {
        try {
          sendEvent("onChange", readStatus())
        } catch (_: Exception) {
          // context went away while the app was closing
        }
      }
    }
    val filter = IntentFilter().apply {
      addAction(Intent.ACTION_BATTERY_CHANGED)
      addAction(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
    }
    ContextCompat.registerReceiver(context, r, filter, ContextCompat.RECEIVER_NOT_EXPORTED)
    receiver = r
  }

  private fun stopListening() {
    val r = receiver ?: return
    receiver = null
    try {
      appContext.reactContext?.unregisterReceiver(r)
    } catch (_: IllegalArgumentException) {
      // already unregistered
    }
  }
}
