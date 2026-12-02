import AVFoundation
import SwiftUI

struct VoiceRecorderView: View {
    @Environment(\.dismiss) private var dismiss
    let onSend: (Data) -> Void
    @State private var recorder: AVAudioRecorder?
    @State private var recording = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            VStack(spacing: 24) {
                Image(systemName: recording ? "waveform" : "mic.circle")
                    .font(.system(size: 64)).foregroundStyle(.tint)
                Text(recording ? "Gravando mensagem de voz" : "Pronto para gravar")
                Button(recording ? "Parar e enviar" : "Iniciar gravação") {
                    if recording { finish() } else { Task { await start() } }
                }.buttonStyle(.borderedProminent)
                if let error { Text(error).foregroundStyle(.red) }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .navigationTitle("Mensagem de voz")
            .toolbar { Button("Cancelar") { recorder?.stop(); dismiss() } }
        }
    }

    private func start() async {
        let granted = await AVAudioApplication.requestRecordPermission()
        guard granted else { error = "Permita o uso do microfone nos Ajustes."; return }
        do {
            try AVAudioSession.sharedInstance().setCategory(.playAndRecord, mode: .default, options: [.defaultToSpeaker])
            try AVAudioSession.sharedInstance().setActive(true)
            let url = FileManager.default.temporaryDirectory.appendingPathComponent("voice-\(UUID().uuidString).m4a")
            recorder = try AVAudioRecorder(url: url, settings: [
                AVFormatIDKey: Int(kAudioFormatMPEG4AAC), AVSampleRateKey: 44_100,
                AVNumberOfChannelsKey: 1, AVEncoderAudioQualityKey: AVAudioQuality.high.rawValue
            ])
            recorder?.record()
            recording = true
        } catch { self.error = error.localizedDescription }
    }

    private func finish() {
        recorder?.stop()
        recording = false
        guard let url = recorder?.url, let data = try? Data(contentsOf: url) else {
            error = "Não foi possível ler o áudio gravado."
            return
        }
        onSend(data)
        dismiss()
    }
}

struct InteractiveComposerView: View {
    @EnvironmentObject private var session: ChatSession
    @Environment(\.dismiss) private var dismiss
    let instance: ChatInstance
    let jid: String
    let onSent: () -> Void
    @State private var kind = "buttons"
    @State private var title = ""
    @State private var descriptionText = ""
    @State private var cta = "Selecionar"
    @State private var items = ""
    @State private var flowID = ""
    @State private var screenID = ""
    @State private var amount = ""
    @State private var selectableCount = 1
    @State private var forms: [ChatForm] = []
    @State private var formID = ""
    @State private var sending = false
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Picker("Tipo", selection: $kind) {
                    if !jid.hasSuffix("@g.us") {
                        Text("Botões").tag("buttons")
                        Text("Lista").tag("list")
                        Text("Formulário").tag("form")
                        if instance.integration == "WHATSAPP-BUSINESS" { Text("Fluxo").tag("flow") }
                        else { Text("PIX Sicoob").tag("sicoob") }
                    }
                    if instance.integration == "WHATSAPP-BAILEYS" { Text("Enquete").tag("poll") }
                }
                if kind == "form" {
                    Picker("Formulário", selection: $formID) {
                        Text("Selecione").tag("")
                        ForEach(forms) { Text($0.title).tag($0.id) }
                    }
                }
                if kind != "sicoob" && kind != "form" { TextField("Título", text: $title) }
                if ["list", "flow", "sicoob"].contains(kind) { TextField("Descrição", text: $descriptionText, axis: .vertical) }
                if ["buttons", "list", "poll"].contains(kind) {
                    TextField("Opções, uma por linha", text: $items, axis: .vertical).lineLimit(3...8)
                }
                if kind == "poll" {
                    Stepper("Máximo de escolhas: \(selectableCount)", value: $selectableCount, in: 1...max(1, items.split(separator: "\n").count))
                }
                if ["list", "flow"].contains(kind) { TextField("Texto do botão", text: $cta) }
                if kind == "flow" {
                    TextField("ID do fluxo", text: $flowID)
                    TextField("ID da tela (opcional)", text: $screenID)
                }
                if kind == "sicoob" { TextField("Valor", text: $amount).keyboardType(.decimalPad) }
                if let error { Text(error).foregroundStyle(.red) }
                Button(sending ? "Enviando…" : "Enviar") { Task { await send() } }
                    .disabled(sending || (kind == "form" ? formID.isEmpty : kind == "flow" ? flowID.isEmpty : kind == "sicoob" ? amount.isEmpty : title.isEmpty))
            }
            .navigationTitle("Mensagem interativa")
            .toolbar { Button("Cancelar") { dismiss() } }
        }
        .task {
            if jid.hasSuffix("@g.us") { kind = "poll" }
            forms = (try? await session.api?.call("/forms/\(instance.name)")) ?? []
        }
    }

    private func send() async {
        guard let api = session.api else { return }
        sending = true
        let number = jid.components(separatedBy: "@").first ?? jid
        let entries = items.split(separator: "\n").map { String($0).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        var payload: [String: JSONValue] = ["number": .string(number), "clientRequestId": .string(UUID().uuidString)]
        let route: String
        switch kind {
        case "buttons":
            route = "sendButtons"
            payload["title"] = .string(title)
            payload["buttons"] = .array(entries.enumerated().map { index, value in .object(["type": .string("reply"), "displayText": .string(value), "id": .string("reply_\(index + 1)")]) })
        case "list":
            route = "sendList"
            payload["title"] = .string(title)
            payload["description"] = .string(descriptionText)
            payload["buttonText"] = .string(cta)
            payload["sections"] = .array([.object(["title": .string(title), "rows": .array(entries.enumerated().map { index, value in .object(["title": .string(value), "description": .string(""), "rowId": .string("row_\(index + 1)")]) })])])
        case "poll":
            route = "sendPoll"
            payload["name"] = .string(title)
            payload["selectableCount"] = .number(Double(selectableCount))
            payload["values"] = .array(entries.map(JSONValue.string))
        case "flow":
            route = "sendFlow"
            payload["flowId"] = .string(flowID)
            payload["body"] = .string(descriptionText)
            payload["cta"] = .string(cta)
            if !title.isEmpty { payload["header"] = .string(title) }
            if !screenID.isEmpty { payload["screenId"] = .string(screenID) }
        case "form":
            guard let selected = forms.first(where: { $0.id == formID }) else { sending = false; return }
            do {
                let invite: JSONValue = try await api.call("/forms/\(instance.name)/\(formID)/invite", method: "POST", body: .object(["remoteJid": .string(jid)]))
                route = "sendButtons"
                payload["title"] = .string(selected.title)
                payload["description"] = .string(selected.description ?? "Preencha o formulário no botão abaixo.")
                payload["buttons"] = .array([.object(["type": .string("url"), "displayText": .string("Abrir formulário"), "url": .string(invite["url"]?.string ?? "")])])
            } catch { self.error = error.localizedDescription; sending = false; return }
        default:
            route = ""
            payload = ["remoteJid": .string(jid), "amount": .string(amount.replacingOccurrences(of: ",", with: ".")), "description": .string(descriptionText)]
        }
        do {
            if kind == "sicoob" { try await api.send("/pix/create-sicoob/\(instance.name)", body: .object(payload)) }
            else { try await api.send("/message/\(route)/\(instance.name)", body: .object(payload)) }
            onSent()
            dismiss()
        } catch { self.error = error.localizedDescription }
        sending = false
    }
}
