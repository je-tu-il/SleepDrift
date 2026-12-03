import SwiftUI
import AVFoundation
import UIKit

final class SleepDroneEngine: ObservableObject {
    private var engine: AVAudioEngine?
    private var node: AVAudioSourceNode?
    @Published var isPlaying = false

    func toggle() {
        isPlaying ? stop() : start()
    }

    func start() {
        stop()
        let audioEngine = AVAudioEngine()
        let format = audioEngine.outputNode.inputFormat(forBus: 0)
        let sampleRate = Float(format.sampleRate)
        var phaseL: Float = 0
        var phaseR: Float = 0
        let freqL: Float = 216.0
        let freqR: Float = 220.0 // 4Hz Theta binaural beat

        let source = AVAudioSourceNode { _, _, frameCount, audioBufferList -> OSStatus in
            let abl = UnsafeMutableAudioBufferListPointer(audioBufferList)
            for frame in 0..<Int(frameCount) {
                let sL = sinf(phaseL) * 0.08
                let sR = sinf(phaseR) * 0.08
                phaseL += 2.0 * .pi * freqL / sampleRate
                phaseR += 2.0 * .pi * freqR / sampleRate
                if phaseL > 2.0 * .pi { phaseL -= 2.0 * .pi }
                if phaseR > 2.0 * .pi { phaseR -= 2.0 * .pi }
                if abl.count >= 2 {
                    abl[0].mData?.assumingMemoryBound(to: Float.self)[frame] = sL
                    abl[1].mData?.assumingMemoryBound(to: Float.self)[frame] = sR
                } else if let buf = abl.first?.mData?.assumingMemoryBound(to: Float.self) {
                    buf[frame] = (sL + sR) * 0.5
                }
            }
            return noErr
        }

        audioEngine.attach(source)
        audioEngine.connect(source, to: audioEngine.mainMixerNode, format: format)
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
            try AVAudioSession.sharedInstance().setActive(true)
            try audioEngine.start()
            engine = audioEngine
            node = source
            isPlaying = true
        } catch {
            isPlaying = false
        }
    }

    func stop() {
        engine?.stop()
        engine = nil
        node = nil
        isPlaying = false
    }
}

struct ContentView: View {
    @ObservedObject var store: StoreManager
    @StateObject private var drone = SleepDroneEngine()
    @AppStorage("sleepdrift_last_hours") private var lastNightHours: Double = 6.5

    @State private var pattern = "4-7-8"
    @State private var phaseText = "Ready"
    @State private var orbScale: CGFloat = 0.65
    @State private var isBreathing = false
    @State private var showPaywall = false

    private var sleepDebt: Double {
        max(0, 8.0 - lastNightHours)
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 22) {
                    // Pattern Picker
                    Picker("Pattern", selection: $pattern) {
                        Text("4-7-8 Sleep").tag("4-7-8")
                        Text("Box (Pro)").tag("Box")
                    }
                    .pickerStyle(.segmented)
                    .onChange(of: pattern) { _, newValue in
                        if newValue == "Box" && !store.isPro {
                            pattern = "4-7-8"
                            showPaywall = true
                        }
                    }

                    // Animated Breathing Orb
                    ZStack {
                        Circle()
                            .fill(
                                RadialGradient(
                                    colors: [Color.indigo.opacity(0.8), Color.indigo.opacity(0.15)],
                                    center: .center,
                                    startRadius: 10,
                                    endRadius: 120
                                )
                            )
                            .frame(width: 220, height: 220)
                            .scaleEffect(orbScale)

                        VStack(spacing: 6) {
                            Text(phaseText)
                                .font(.title2.bold())
                            Text(isBreathing ? "Tap to stop" : "Tap to start 4-7-8")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    .frame(height: 240)
                    .onTapGesture {
                        toggleBreathing()
                    }

                    // Binaural Theta Drone
                    Button {
                        if !store.isPro {
                            showPaywall = true
                        } else {
                            drone.toggle()
                        }
                    } label: {
                        HStack {
                            Image(systemName: drone.isPlaying ? "waveform.circle.fill" : "moon.stars.fill")
                                .font(.title2)
                                .foregroundStyle(.indigo)
                            VStack(alignment: .leading) {
                                Text(drone.isPlaying ? "432Hz Theta Drone Playing" : "432Hz Theta Wind-Down")
                                    .font(.headline)
                                Text(store.isPro ? "Offline synthesized binaural audio" : "Pro feature · Tap to unlock")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                            Spacer()
                        }
                        .padding()
                        .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                    }
                    .buttonStyle(.plain)

                    // Sleep Debt Estimator
                    VStack(alignment: .leading, spacing: 10) {
                        HStack {
                            Text("Last Night's Sleep")
                                .font(.headline)
                            Spacer()
                            Text(String(format: "%.1fh", lastNightHours))
                                .font(.headline.bold())
                                .foregroundStyle(.indigo)
                        }
                        Slider(value: $lastNightHours, in: 3...10, step: 0.5)
                        Text(sleepDebt == 0 ? "Zero sleep debt! Optimal recovery." : String(format: "Estimated sleep debt: %.1f hours tonight", sleepDebt))
                            .font(.caption)
                            .foregroundStyle(sleepDebt > 1.5 ? .orange : .green)
                    }
                    .padding()
                    .background(Color(.secondarySystemBackground), in: RoundedRectangle(cornerRadius: 16))
                }
                .padding()
            }
            .navigationTitle("SleepDrift")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showPaywall = true } label: {
                        Image(systemName: "crown.fill").foregroundStyle(.yellow)
                    }
                }
            }
            .sheet(isPresented: $showPaywall) {
                PaywallView(store: store)
            }
        }
    }

    private func toggleBreathing() {
        isBreathing.toggle()
        if isBreathing {
            runCycle()
        } else {
            phaseText = "Ready"
            withAnimation(.easeOut(duration: 0.5)) { orbScale = 0.65 }
        }
    }

    private func runCycle() {
        guard isBreathing else { return }
        phaseText = "Inhale (4s)"
        UIImpactFeedbackGenerator(style: .soft).impactOccurred()
        withAnimation(.easeInOut(duration: 4)) { orbScale = 1.0 }

        DispatchQueue.main.asyncAfter(deadline: .now() + 4) {
            guard isBreathing else { return }
            phaseText = "Hold (7s)"
            DispatchQueue.main.asyncAfter(deadline: .now() + 7) {
                guard isBreathing else { return }
                phaseText = "Exhale (8s)"
                UIImpactFeedbackGenerator(style: .light).impactOccurred()
                withAnimation(.easeInOut(duration: 8)) { orbScale = 0.65 }
                DispatchQueue.main.asyncAfter(deadline: .now() + 8) {
                    runCycle()
                }
            }
        }
    }
}
