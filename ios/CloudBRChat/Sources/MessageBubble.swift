import AVKit
import SwiftUI

struct MessageBubble: View {
    @EnvironmentObject private var session: ChatSession
    let message: ChatMessage
    let reactions: [String]
    let gallery: [ChatMessage]
    let instance: ChatInstance
    let isGroup: Bool
    let onReply: () -> Void
    let onForward: () -> Void
    let onJump: (String) -> Void
    let onChange: () -> Void
    let onError: (String) -> Void
    @State private var mediaData: Data?
    @State private var mediaMime: String?
    @State private var showMedia = false
    @State private var activeMediaID: String?

    var body: some View {
        HStack {
            if message.key.fromMe { Spacer(minLength: 50) }
            VStack(alignment: .leading, spacing: 5) {
                if isGroup && !message.key.fromMe {
                    Text(message.pushName ?? message.key.participant ?? "Participante")
                        .font(.caption.bold()).foregroundStyle(.tint)
                }
                if let quote = quotedText {
                    Button {
                        if let quotedID { onJump(quotedID) }
                    } label: {
                        Text(quote).font(.caption).foregroundStyle(.secondary).lineLimit(2)
                            .padding(6).frame(maxWidth: .infinity, alignment: .leading)
                            .background(.black.opacity(0.06), in: RoundedRectangle(cornerRadius: 5))
                    }.buttonStyle(.plain).disabled(quotedID == nil)
                }
                content
                if !message.text.isEmpty && !rendersOwnText { Text(message.text).textSelection(.enabled) }
                if !reactions.isEmpty { Text(reactions.joined(separator: " ")).font(.caption) }
                HStack(spacing: 4) {
                    Spacer()
                    Text(message.timestamp.formatted(date: .omitted, time: .shortened))
                    if message.status == "EDITED" { Text("· editada") }
                }.font(.caption2).foregroundStyle(.secondary)
            }
            .padding(9)
            .frame(maxWidth: 300, alignment: .leading)
            .background(message.key.fromMe ? Color.accentColor.opacity(0.16) : Color.gray.opacity(0.14), in: RoundedRectangle(cornerRadius: 13))
            .contextMenu {
                Button("Responder", systemImage: "arrowshape.turn.up.left", action: onReply)
                if instance.integration == "WHATSAPP-BAILEYS" {
                    Button("Encaminhar", systemImage: "arrowshape.turn.up.right", action: onForward)
                }
                if !message.text.isEmpty {
                    Button("Copiar", systemImage: "doc.on.doc") { UIPasteboard.general.string = message.text }
                }
                if ["WHATSAPP-BAILEYS", "WHATSAPP-BUSINESS"].contains(instance.integration) {
                    Menu("Reagir") {
                        ForEach(["👍", "❤️", "😂", "😮", "😢", "🙏"], id: \.self) { emoji in
                            Button(emoji) { Task { await react(emoji) } }
                        }
                        Button("Remover reação") { Task { await react("") } }
                    }
                }
                if message.key.fromMe && instance.integration == "WHATSAPP-BAILEYS" {
                    Button("Excluir para todos", systemImage: "trash", role: .destructive) { Task { await delete() } }
                }
            }
            if !message.key.fromMe { Spacer(minLength: 50) }
        }
        .sheet(isPresented: $showMedia) {
            NavigationStack {
                Group {
                    if let mediaData, let image = UIImage(data: mediaData) {
                        Image(uiImage: image).resizable().scaledToFit()
                    } else if let mediaData, mediaMime?.hasPrefix("video/") == true {
                        VideoPlayer(player: AVPlayer(url: temporaryURL(data: mediaData, extension: "mp4")))
                    } else if let mediaData {
                        ShareLink("Compartilhar arquivo", item: temporaryURL(data: mediaData, extension: "bin"))
                    }
                }
                .navigationTitle("Mídia")
                .toolbar { Button("Fechar") { showMedia = false } }
                .safeAreaInset(edge: .bottom) {
                    if let activeMediaID, let index = gallery.firstIndex(where: { $0.key.id == activeMediaID }), gallery.count > 1 {
                        HStack {
                            Button("Anterior", systemImage: "chevron.left") { Task { await openMedia(gallery[(index - 1 + gallery.count) % gallery.count]) } }
                            Spacer()
                            Text("\(index + 1) / \(gallery.count)").font(.caption)
                            Spacer()
                            Button("Próxima", systemImage: "chevron.right") { Task { await openMedia(gallery[(index + 1) % gallery.count]) } }
                        }.padding()
                    }
                }
            }
        }
    }

    @ViewBuilder private var content: some View {
        switch message.type {
        case "imageMessage", "stickerMessage":
            mediaButton(icon: "photo", title: "Imagem")
        case "videoMessage":
            mediaButton(icon: "play.rectangle", title: "Vídeo")
        case "audioMessage":
            mediaButton(icon: "waveform", title: "Áudio")
        case "documentMessage", "documentWithCaptionMessage":
            mediaButton(icon: "doc", title: message.content["documentMessage"]?["fileName"]?.string ?? "Documento")
        case "contactMessage":
            contactContent
        case "locationMessage":
            locationContent
        case "pollCreationMessage", "pollCreationMessageV2", "pollCreationMessageV3":
            pollContent
        case "listMessage":
            listContent
        case "interactiveMessage", "buttonsMessage", "templateMessage", "flowMessage":
            interactiveContent
        case "pollUpdateMessage":
            Label("Voto registrado na enquete", systemImage: "checkmark.circle")
        default:
            if message.text.isEmpty { Text(message.type.isEmpty ? "Mensagem" : message.type).foregroundStyle(.secondary) }
        }
    }

    private var rendersOwnText: Bool {
        ["contactMessage", "locationMessage", "pollCreationMessage", "pollCreationMessageV2", "pollCreationMessageV3",
         "listMessage", "interactiveMessage", "buttonsMessage", "templateMessage", "flowMessage"].contains(message.type)
    }

    @ViewBuilder private var contactContent: some View {
        let contact = message.content["contactMessage"]
        let vcard = contact?["vcard"]?.string ?? ""
        let name = contact?["displayName"]?.string ?? vcard.components(separatedBy: "\n").first(where: { $0.hasPrefix("FN:") })?.dropFirst(3).description ?? "Contato"
        let numbers = vcard.components(separatedBy: "\n").filter { $0.range(of: #"^(item\d+\.)?TEL(;[^:]*)?:"#, options: .regularExpression) != nil }
            .compactMap { $0.components(separatedBy: ":").last?.trimmingCharacters(in: .whitespacesAndNewlines) }
        Label(name, systemImage: "person.crop.rectangle")
        ForEach(Array(Set(numbers)).sorted(), id: \.self) { number in
            if let url = URL(string: "tel:\(number.filter { $0.isNumber || $0 == "+" })") {
                Link(number, destination: url).font(.caption)
            }
        }
    }

    @ViewBuilder private var locationContent: some View {
        let location = message.content["locationMessage"]
        Label(location?["name"]?.string ?? "Localização", systemImage: "mappin.and.ellipse")
        if let address = location?["address"]?.string { Text(address).font(.caption) }
        if let lat = location?["degreesLatitude"]?.string, let lon = location?["degreesLongitude"]?.string,
           let url = URL(string: "https://www.google.com/maps/search/?api=1&query=\(lat),\(lon)") {
            Link("Abrir no mapa", destination: url).font(.caption)
        }
    }

    @ViewBuilder private var pollContent: some View {
        let poll = message.content[message.type]
        Label(poll?["name"]?.string ?? "Enquete", systemImage: "chart.bar")
        ForEach(Array((poll?["options"]?.array ?? []).enumerated()), id: \.offset) { _, option in
            Text(option["optionName"]?.string ?? option["name"]?.string ?? "Opção")
                .font(.caption).padding(6).frame(maxWidth: .infinity, alignment: .leading)
                .background(.black.opacity(0.05), in: RoundedRectangle(cornerRadius: 5))
        }
    }

    @ViewBuilder private var listContent: some View {
        let list = message.content["listMessage"]
        Text(list?["title"]?.string ?? "Lista").font(.subheadline.bold())
        if let description = list?["description"]?.string { Text(description).font(.caption) }
        ForEach(Array((list?["sections"]?.array ?? []).enumerated()), id: \.offset) { _, section in
            if let title = section["title"]?.string { Text(title).font(.caption.bold()) }
            ForEach(Array((section["rows"]?.array ?? []).enumerated()), id: \.offset) { _, row in
                VStack(alignment: .leading, spacing: 2) {
                    Text(row["title"]?.string ?? "Opção")
                    if let detail = row["description"]?.string { Text(detail).font(.caption2) }
                }.padding(6).frame(maxWidth: .infinity, alignment: .leading)
                    .background(.black.opacity(0.05), in: RoundedRectangle(cornerRadius: 5))
            }
        }
    }

    @ViewBuilder private var interactiveContent: some View {
        let interactive = message.content["interactiveMessage"] ?? message.content["buttonsMessage"] ?? message.content["templateMessage"]
        Text(interactive?["body"]?["text"]?.string ?? interactive?["contentText"]?.string ?? interactive?["text"]?.string ?? "Mensagem interativa")
        let buttons = interactive?["nativeFlowMessage"]?["buttons"]?.array ?? interactive?["buttons"]?.array ?? []
        ForEach(Array(buttons.enumerated()), id: \.offset) { _, button in
            let params = button["buttonParamsJson"]?.string.flatMap { try? JSONDecoder().decode(JSONValue.self, from: Data($0.utf8)) }
            let label = params?["display_text"]?.string ?? button["buttonText"]?["displayText"]?.string ?? "Opção"
            if let urlText = params?["url"]?.string, let url = URL(string: urlText), ["https", "http"].contains(url.scheme ?? "") {
                Link(label, destination: url).font(.caption)
            } else if let code = params?["copy_code"]?.string {
                Button(label) { UIPasteboard.general.string = code }.font(.caption)
            } else {
                Text(label).font(.caption)
            }
        }
    }

    private var quotedText: String? {
        let body = message.content["extendedTextMessage"] ?? message.content["imageMessage"] ?? message.content["videoMessage"]
        let quoted = body?["contextInfo"]?["quotedMessage"] ?? message.content["contextInfo"]?["quotedMessage"]
        return quoted?["conversation"]?.string ?? quoted?["extendedTextMessage"]?["text"]?.string
    }

    private var quotedID: String? {
        let body = message.content["extendedTextMessage"] ?? message.content["imageMessage"] ?? message.content["videoMessage"]
        let context = body?["contextInfo"] ?? message.content["contextInfo"]
        return context?["stanzaId"]?.string ?? context?["quotedMessage"]?["key"]?["id"]?.string
    }

    private func mediaButton(icon: String, title: String) -> some View {
        Button { Task { await openMedia(message) } } label: { Label(title, systemImage: icon).frame(minHeight: 50) }
    }

    private func openMedia(_ source: ChatMessage) async {
        guard let api = session.api else { return }
        do {
            let stored = source.message["base64"]?.string
            let fetched = stored == nil || source.type == "audioMessage" ? try await api.media(instance, message: source) : nil
            let encoded = fetched?["base64"]?.string ?? stored ?? ""
            let content = encoded.components(separatedBy: "base64,").last ?? encoded
            guard let data = Data(base64Encoded: content) else { throw ChatAPIError.invalidResponse }
            mediaData = data
            mediaMime = fetched?["mimetype"]?.string ?? source.content[source.type]?["mimetype"]?.string
            activeMediaID = source.key.id
            if source.type == "audioMessage" {
                AudioPlayback.shared.play(data: data, mime: mediaMime)
            } else { showMedia = true }
        } catch { onError(error.localizedDescription) }
    }

    private func react(_ emoji: String) async {
        do { try await session.api?.react(instance, message: message, emoji: emoji); onChange() }
        catch { onError(error.localizedDescription) }
    }

    private func delete() async {
        do { try await session.api?.deleteMessage(instance, message: message); onChange() }
        catch { onError(error.localizedDescription) }
    }

    private func temporaryURL(data: Data, extension ext: String) -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("chat-\(message.key.id).\(ext)")
        try? data.write(to: url)
        return url
    }
}

final class AudioPlayback {
    static let shared = AudioPlayback()
    private var player: AVAudioPlayer?

    func play(data: Data, mime: String?) {
        do {
            try AVAudioSession.sharedInstance().setCategory(.playback)
            player = try AVAudioPlayer(data: data)
            player?.play()
        } catch { print("Audio playback failed: \(error)") }
    }
}
