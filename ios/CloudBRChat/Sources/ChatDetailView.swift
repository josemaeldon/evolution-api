import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers

struct ChatDetailView: View {
    @EnvironmentObject private var session: ChatSession
    @Environment(\.dismiss) private var dismiss
    let instance: ChatInstance
    let chat: ChatConversation
    let contacts: [ChatContact]
    let organization: Organization?
    @State private var messages: [ChatMessage] = []
    @State private var pages = 1
    @State private var loadedPage = 0
    @State private var draft = ""
    @State private var quoted: ChatMessage?
    @State private var forwardMessage: ChatMessage?
    @State private var forwardSearch = ""
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var fileURL: URL?
    @State private var showFilePicker = false
    @State private var showInteractive = false
    @State private var showForward = false
    @State private var showDeleteChat = false
    @State private var showVoice = false
    @State private var typing = false
    @State private var sending = false
    @State private var errorMessage: String?
    @State private var typingTask: Task<Void, Never>?
    @State private var presenceTask: Task<Void, Never>?

    private var title: String { organization?.contacts.first(where: { $0.remoteJid == chat.remoteJid })?.customName ?? chat.displayName }

    private static func normalizedJid(_ jid: String) -> String {
        jid.trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
            .replacingOccurrences(of: ":\\d+(?=@)", with: "", options: .regularExpression)
            .replacingOccurrences(of: "@c.us", with: "@s.whatsapp.net")
    }

    private var timeline: (items: [ChatMessage], reactions: [String: [String]]) {
        var items: [ChatMessage] = []
        var reactions: [String: [String: String]] = [:]
        var edits: [String: JSONValue] = [:]
        for message in messages {
            if message.type == "reactionMessage", let reaction = message.message["reactionMessage"],
               let target = reaction["key"]?["id"]?.string {
                let sender = message.key.fromMe ? "self" : message.key.participant ?? message.key.remoteJid
                let emoji = reaction["text"]?.string ?? ""
                if emoji.isEmpty { reactions[target]?[sender] = nil }
                else { reactions[target, default: [:]][sender] = emoji }
            } else if message.type == "protocolMessage", let protocolMessage = message.message["protocolMessage"],
                      let target = protocolMessage["key"]?["id"]?.string,
                      let edited = protocolMessage["editedMessage"] {
                edits[target] = edited
            } else { items.append(message) }
        }
        items = items.map { message in
            guard let edited = edits[message.key.id] else { return message }
            return ChatMessage(id: message.id, key: message.key, pushName: message.pushName,
                               messageType: edited.object?.keys.first(where: { $0.hasSuffix("Message") }) ?? message.messageType,
                               message: edited, messageTimestamp: message.messageTimestamp, status: "EDITED",
                               managerSenderName: message.managerSenderName)
        }
        return (items, reactions.mapValues { Array($0.values) })
    }

    var body: some View {
        VStack(spacing: 0) {
            ScrollViewReader { proxy in
                let display = timeline
                let galleryImages = display.items.filter { ["imageMessage", "stickerMessage"].contains($0.type) }
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if loadedPage < pages {
                            Button("Carregar mensagens anteriores") { Task { await loadOlder() } }
                                .frame(maxWidth: .infinity).padding()
                        }
                        ForEach(Array(display.items.enumerated()), id: \.element.id) { index, message in
                            if index == 0 || !Calendar.current.isDate(message.timestamp, inSameDayAs: display.items[index - 1].timestamp) {
                                Text(message.timestamp.formatted(date: .abbreviated, time: .omitted))
                                    .font(.caption).foregroundStyle(.secondary)
                                    .frame(maxWidth: .infinity).padding(.vertical, 6)
                            }
                            MessageBubble(message: message, reactions: display.reactions[message.key.id] ?? [],
                                          gallery: galleryImages,
                                          instance: instance, isGroup: chat.isGroup,
                                          onReply: { quoted = message }, onForward: { forwardMessage = message; showForward = true },
                                          onJump: { target in Task { await jump(to: target, proxy: proxy) } },
                                          onChange: { Task { await reload() } }, onError: { errorMessage = $0 })
                                .id(message.key.id)
                        }
                        if typing { TypingBubble() }
                        Color.clear.frame(height: 1).id("bottom")
                    }.padding(12)
                }
                .defaultScrollAnchor(.bottom)
                .onChange(of: messages.count) { _, _ in withAnimation { proxy.scrollTo("bottom", anchor: .bottom) } }
                .onChange(of: typing) { _, _ in withAnimation { proxy.scrollTo("bottom", anchor: .bottom) } }
            }
            Divider()
            if let quoted {
                HStack {
                    Image(systemName: "arrowshape.turn.up.left")
                    Text(quoted.text.isEmpty ? quoted.type : quoted.text).lineLimit(1)
                    Spacer()
                    Button { self.quoted = nil } label: { Image(systemName: "xmark.circle.fill") }
                }.padding(.horizontal).padding(.top, 8).font(.caption)
            }
            if let fileURL {
                HStack {
                    Image(systemName: "paperclip")
                    Text(fileURL.lastPathComponent).lineLimit(1)
                    Spacer()
                    Button { self.fileURL = nil } label: { Image(systemName: "xmark.circle.fill") }
                }.padding(.horizontal).padding(.top, 8).font(.caption)
            }
            HStack(alignment: .bottom, spacing: 8) {
                Menu {
                    PhotosPicker(selection: $selectedPhoto, matching: .any(of: [.images, .videos])) {
                        Label("Foto ou vídeo", systemImage: "photo")
                    }
                    Button("Arquivo", systemImage: "doc") { showFilePicker = true }
                    Button("Gravar áudio", systemImage: "mic") { showVoice = true }
                    if ["WHATSAPP-BAILEYS", "WHATSAPP-BUSINESS"].contains(instance.integration) && !(chat.isGroup && instance.integration == "WHATSAPP-BUSINESS") {
                        Button("Mensagem interativa", systemImage: "list.bullet.rectangle") { showInteractive = true }
                    }
                } label: { Image(systemName: "plus.circle.fill").font(.title2) }
                TextField("Mensagem", text: $draft, axis: .vertical)
                    .lineLimit(1...6)
                    .onChange(of: draft) { _, value in updateTyping(value) }
                Menu {
                    Button("Negrito") { draft = "*\(draft)*" }
                    Button("Itálico") { draft = "_\(draft)_" }
                    Button("Tachado") { draft = "~\(draft)~" }
                    Button("Monoespaçado") { draft = "`\(draft)`" }
                    Button("Citação") { draft = "> \(draft)" }
                    Button("Lista") { draft = "- \(draft)" }
                    Button("Nome do contato") { draft += "{{nome}}" }
                    Button("Primeiro nome") { draft += "{{primeiro_nome}}" }
                    Button("Telefone") { draft += "{{telefone}}" }
                    Button("Data de nascimento") { draft += "{{data_nascimento}}" }
                    Button("Aniversário") { draft += "{{aniversario}}" }
                    Button("Idade") { draft += "{{idade}}" }
                    Button("Etiquetas") { draft += "{{etiquetas}}" }
                } label: { Image(systemName: "textformat").font(.title3) }
                Button { Task { await send() } } label: {
                    Image(systemName: "arrow.up.circle.fill").font(.title2)
                }.disabled(sending || (draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && fileURL == nil))
            }.padding(10)
        }
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button("Atualizar", systemImage: "arrow.clockwise") { Task { await reload() } }
                    Button("Excluir conversa", systemImage: "trash", role: .destructive) { showDeleteChat = true }
                    if chat.isGroup {
                        Button("Sair do grupo", systemImage: "rectangle.portrait.and.arrow.right") { Task { await leaveGroup(delete: false) } }
                        Button("Apagar grupo", systemImage: "trash", role: .destructive) { Task { await leaveGroup(delete: true) } }
                    }
                } label: { Image(systemName: "ellipsis.circle") }
            }
        }
        .task {
            await reload()
            if instance.integration == "WHATSAPP-BAILEYS" { try? await session.api?.subscribePresence(instance, jid: chat.remoteJid) }
            session.onMessage = { message in
                guard message.key.remoteJid == chat.remoteJid else { return }
                if let index = messages.firstIndex(where: { $0.key.id == message.key.id }) { messages[index] = message }
                else { messages.append(message); messages.sort { $0.timestamp < $1.timestamp } }
                Task { await markRead() }
            }
            session.onPresence = { jids, active in
                let selected = Self.normalizedJid(chat.remoteJid)
                guard jids.contains(where: { Self.normalizedJid($0) == selected }) else { return }
                typing = active
                presenceTask?.cancel()
                if active {
                    presenceTask = Task {
                        try? await Task.sleep(for: .seconds(15))
                        if !Task.isCancelled { typing = false }
                    }
                }
            }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if !Task.isCancelled { await refreshLatest() }
            }
        }
        .onDisappear {
            typingTask?.cancel()
            presenceTask?.cancel()
            Task { try? await session.api?.presence(instance, jid: chat.remoteJid, state: "paused") }
        }
        .onChange(of: selectedPhoto) { _, photo in Task { await importPhoto(photo) } }
        .fileImporter(isPresented: $showFilePicker, allowedContentTypes: [.item], allowsMultipleSelection: false) { result in
            if case .success(let urls) = result { fileURL = urls.first }
            else if case .failure(let issue) = result { errorMessage = issue.localizedDescription }
        }
        .sheet(isPresented: $showVoice) { VoiceRecorderView { data in Task { await sendVoice(data) } } }
        .sheet(isPresented: $showInteractive) { InteractiveComposerView(instance: instance, jid: chat.remoteJid) { Task { await reload() } } }
        .sheet(isPresented: $showForward) {
            NavigationStack {
                Form {
                    TextField("Nome ou número com DDI e DDD", text: $forwardSearch)
                    ForEach(contacts.filter { forwardSearch.isEmpty || ($0.pushName ?? "").localizedCaseInsensitiveContains(forwardSearch) || $0.remoteJid.contains(forwardSearch) }) { contact in
                        Button(contact.pushName ?? contact.remoteJid) { Task { await forward(to: contact.remoteJid) } }
                    }
                    let digits = forwardSearch.filter(\.isNumber)
                    if (8...15).contains(digits.count) {
                        Button("Encaminhar para \(digits)") { Task { await forward(to: digits) } }
                    }
                }.navigationTitle("Encaminhar")
                    .toolbar { Button("Cancelar") { showForward = false } }
            }
        }
        .confirmationDialog("Excluir esta conversa e suas mensagens?", isPresented: $showDeleteChat) {
            Button("Excluir conversa", role: .destructive) { Task { await deleteChat() } }
        }
        .alert("Erro", isPresented: Binding(get: { errorMessage != nil }, set: { if !$0 { errorMessage = nil } })) {
            Button("OK") { errorMessage = nil }
        } message: { Text(errorMessage ?? "") }
    }

    private func reload() async {
        guard let api = session.api else { return }
        do {
            let result = try await api.messages(instance, jid: chat.remoteJid, page: 1)
            messages = result.records.sorted { $0.timestamp < $1.timestamp }
            pages = result.pages
            loadedPage = 1
            await markRead()
        } catch { errorMessage = error.localizedDescription }
    }

    private func refreshLatest() async {
        guard let page = try? await session.api?.messages(instance, jid: chat.remoteJid, page: 1) else { return }
        var indexed = Dictionary(uniqueKeysWithValues: messages.map { ($0.key.id, $0) })
        for message in page.records { indexed[message.key.id] = message }
        messages = indexed.values.sorted { $0.timestamp < $1.timestamp }
        await markRead()
    }

    private func loadOlder() async {
        guard let page = try? await session.api?.messages(instance, jid: chat.remoteJid, page: loadedPage + 1) else { return }
        let existing = Set(messages.map(\.key.id))
        messages = (page.records.filter { !existing.contains($0.key.id) } + messages).sorted { $0.timestamp < $1.timestamp }
        loadedPage += 1
    }

    private func jump(to id: String, proxy: ScrollViewProxy) async {
        while !messages.contains(where: { $0.key.id == id }) && loadedPage < pages {
            let previousPage = loadedPage
            await loadOlder()
            if loadedPage == previousPage { break }
        }
        if messages.contains(where: { $0.key.id == id }) {
            withAnimation { proxy.scrollTo(id, anchor: .center) }
        }
    }

    private func markRead() async {
        let unread = messages.filter { !$0.key.fromMe && $0.status == "DELIVERY_ACK" }
        try? await session.api?.read(instance, messages: unread)
    }

    private func updateTyping(_ value: String) {
        guard instance.integration == "WHATSAPP-BAILEYS" else { return }
        typingTask?.cancel()
        if !value.isEmpty {
            Task { try? await session.api?.presence(instance, jid: chat.remoteJid, state: "composing") }
            typingTask = Task {
                try? await Task.sleep(for: .seconds(3))
                if !Task.isCancelled { try? await session.api?.presence(instance, jid: chat.remoteJid, state: "paused") }
            }
        } else { Task { try? await session.api?.presence(instance, jid: chat.remoteJid, state: "paused") } }
    }

    private func send() async {
        guard let api = session.api else { return }
        sending = true
        do {
            if let fileURL {
                let accessed = fileURL.startAccessingSecurityScopedResource()
                defer { if accessed { fileURL.stopAccessingSecurityScopedResource() } }
                let data = try Data(contentsOf: fileURL)
                guard data.count <= 25 * 1024 * 1024 else { throw ChatAPIError.server(413, "Arquivo maior que 25 MB") }
                let mime = UTType(filenameExtension: fileURL.pathExtension)?.preferredMIMEType ?? "application/octet-stream"
                try await api.sendMedia(instance, jid: chat.remoteJid, data: data, mime: mime, fileName: fileURL.lastPathComponent,
                                        caption: draft, quoted: quoted, signed: session.account?.signMessages == true)
                self.fileURL = nil
            } else {
                let text = personalize(draft.trimmingCharacters(in: .whitespacesAndNewlines))
                try await api.sendText(instance, jid: chat.remoteJid, text: text, quoted: quoted, signed: session.account?.signMessages == true)
            }
            draft = ""
            quoted = nil
            try? await api.presence(instance, jid: chat.remoteJid, state: "paused")
            await refreshLatest()
        } catch { errorMessage = error.localizedDescription }
        sending = false
    }

    private func personalize(_ text: String) -> String {
        let contact = organization?.contacts.first(where: { $0.remoteJid == chat.remoteJid })
        let phone = chat.remoteJid.components(separatedBy: "@").first ?? ""
        let name = title
        let birthday = contact?.birthDate.flatMap { ISO8601DateFormatter().date(from: $0) }
        let date = birthday?.formatted(.dateTime.day().month().year().locale(Locale(identifier: "pt_BR"))) ?? ""
        let anniversary = birthday?.formatted(.dateTime.day().month().locale(Locale(identifier: "pt_BR"))) ?? ""
        let age = birthday.map { String(Calendar.current.dateComponents([.year], from: $0, to: .now).year ?? 0) } ?? ""
        let values = [
            "nome": name, "primeiro_nome": name.components(separatedBy: " ").first ?? name,
            "telefone": phone, "data_nascimento": date, "aniversario": anniversary,
            "idade": age, "etiquetas": contact?.labels?.map(\.name).joined(separator: ", ") ?? ""
        ]
        var result = text
        for (key, value) in values {
            result = result.replacingOccurrences(of: "{{\(key)}}", with: value, options: .caseInsensitive)
        }
        return result
    }

    private func importPhoto(_ photo: PhotosPickerItem?) async {
        guard let photo, let data = try? await photo.loadTransferable(type: Data.self) else { return }
        let ext = photo.supportedContentTypes.first?.preferredFilenameExtension ?? "jpg"
        let destination = FileManager.default.temporaryDirectory.appendingPathComponent("attachment-\(UUID().uuidString).\(ext)")
        do { try data.write(to: destination); fileURL = destination }
        catch { errorMessage = error.localizedDescription }
    }

    private func sendVoice(_ data: Data) async {
        guard let api = session.api else { return }
        do { try await api.sendVoice(instance, jid: chat.remoteJid, data: data, quoted: quoted); quoted = nil; await refreshLatest() }
        catch { errorMessage = error.localizedDescription }
    }

    private func forward(to jid: String) async {
        guard let api = session.api, let forwardMessage else { return }
        do { try await api.forward(instance, message: forwardMessage, to: jid.filter(\.isNumber)); showForward = false }
        catch { errorMessage = error.localizedDescription }
    }

    private func deleteChat() async {
        do { try await session.api?.deleteConversation(instance, jid: chat.remoteJid); dismiss() }
        catch { errorMessage = error.localizedDescription }
    }

    private func leaveGroup(delete: Bool) async {
        do { try await session.api?.leaveGroup(instance, jid: chat.remoteJid, delete: delete); dismiss() }
        catch { errorMessage = error.localizedDescription }
    }
}

struct TypingBubble: View {
    var body: some View {
        HStack(spacing: 4) {
            Text("Digitando…").font(.caption).foregroundStyle(.secondary).padding(.trailing, 4)
            ForEach(0..<3) { _ in Circle().fill(.secondary).frame(width: 6, height: 6) }
        }.padding(12).background(.gray.opacity(0.15), in: RoundedRectangle(cornerRadius: 14))
            .frame(maxWidth: .infinity, alignment: .leading).accessibilityLabel("Contato digitando")
    }
}
