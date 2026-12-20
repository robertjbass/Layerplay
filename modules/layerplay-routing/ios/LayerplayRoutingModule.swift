import AVFoundation
import AVKit
import ExpoModulesCore

// iOS owns the list of available output accessories. Present its picker
// rather than guessing which paired Bluetooth devices are selectable.
final class LayerplayPicker: ExpoView {
  private let picker = AVRoutePickerView()

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    picker.tintColor = .white
    picker.activeTintColor = .systemOrange
    addSubview(picker)
  }

  override func layoutSubviews() {
    super.layoutSubviews()
    picker.frame = bounds
  }
}

public final class LayerplayRoutingModule: Module {
  public func definition() -> ModuleDefinition {
    Name("LayerplayRouting")

    View(LayerplayPicker.self) {}

    AsyncFunction("configure") { (uid: String, output: String) in
      let session = AVAudioSession.sharedInstance()
      // Hands-free routes couple their input and output. Keep HFP off
      // when the phone mic and stereo Bluetooth playback are requested.
      var options: AVAudioSession.CategoryOptions = [.allowBluetoothA2DP]
      if output == "" {
        #if compiler(>=6.2)
        options.insert(.allowBluetoothHFP)
        #else
        options.insert(.allowBluetooth)
        #endif
      }
      if output != "stereo" { options.insert(.defaultToSpeaker) }
      try session.setCategory(.playAndRecord, mode: .default, options: options)
      try? session.setPreferredIOBufferDuration(0.005)
      try session.setActive(true)
      try session.overrideOutputAudioPort(output == "speaker" ? .speaker : .none)
      let selected = session.availableInputs?.first { $0.uid == uid }
      if !uid.isEmpty && selected == nil {
        throw NSError(domain: "Layerplay", code: 1, userInfo: [
          NSLocalizedDescriptionKey: "This microphone is unavailable with the selected output."
        ])
      }
      try session.setPreferredInput(selected)
    }

    Function("inputs") { () -> [[String: String]] in
      (AVAudioSession.sharedInstance().availableInputs ?? []).map { port in
        ["uid": port.uid, "name": port.portName]
      }
    }
    Function("current") { () -> [String: [String: String]] in
      let route = AVAudioSession.sharedInstance().currentRoute
      var devices = [String: [String: String]]()
      if let port = route.inputs.first {
        devices["input"] = ["uid": port.uid, "name": port.portName]
      }
      if let port = route.outputs.first {
        let portType = port.portType
        let isWireless = portType == .bluetoothA2DP || portType == .bluetoothLE
        let kind = isWireless ? "stereo" : portType == .builtInSpeaker ? "speaker" : port.uid
        devices["output"] = ["uid": kind, "name": port.portName]
      }
      return devices
    }
  }
}
