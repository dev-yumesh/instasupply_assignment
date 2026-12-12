Pod::Spec.new do |s|
  s.name           = 'BatteryStatus'
  s.version        = '1.0.0'
  s.summary        = 'Battery level and Low Power Mode for QuickDrop'
  s.description    = 'Local Expo module written in Swift that reads UIDevice battery state and ProcessInfo low power mode.'
  s.author         = 'QuickDrop'
  s.homepage       = 'https://github.com/dev-yumesh/quickdrop_assignment'
  s.license        = 'MIT'
  s.platforms      = { :ios => '15.1' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,swift}"
end
