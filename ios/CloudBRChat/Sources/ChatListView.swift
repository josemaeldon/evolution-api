import SwiftUI

struct LoginView: View {
    @EnvironmentObject private var session: ChatSession
    @State private var email = ""
    @State private var password = ""

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("https://seu-servidor.com", text: $session.serverAddress)
                        .textContentType(.URL).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("E-mail", text: $email).textContentType(.username).keyboardType(.emailAddress)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    SecureField("Senha", text: $password).textContentType(.password)
                } header: { Text("Gerenciador") }
                Section {
                    Button(session.loading ? "Entrando…" : "Entrar") {
                        Task { await session.login(email: email, password: password) }
                    }
                    .disabled(session.loading || email.isEmpty || password.isEmpty)
                }
                if let error = session.error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("CloudBR Chat")
        }
    }
}

struct InstanceListView: View {
    @EnvironmentObject private var session: ChatSession

    var body: some View {
        NavigationStack {
            List(session.instances) { instance in
                NavigationLink(value: instance) {
                    HStack(spacing: 12) {
                        Image(systemName: "message.fill").font(.title2).foregroundStyle(.tint)
                        VStack(alignment: .leading) {
                            Text(instance.name).font(.headline)
                            Text(instance.connectionStatus ?? instance.integration).font(.caption).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            .navigationDestination(for: ChatInstance.self) { instance in ChatListView(instance: instance) }
            .navigationTitle("Instâncias")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Menu {
                        Button("Atualizar", systemImage: "arrow.clockwise") { Task { try? await session.loadInstances() } }
                        Button("Sair", systemImage: "rectangle.portrait.and.arrow.right", role: .destructive) { Task { await session.logout() } }
                    } label: { Image(systemName: "ellipsis.circle") }
                }
            }
            .refreshable { try? await session.loadInstances() }
            .overlay { if session.instances.isEmpty { ContentUnavailableView("Nenhuma instância", systemImage: "message") } }
        }
    }
}

struct ChatListView: View {
    @EnvironmentObject private var session: ChatSession
    let instance: ChatInstance
    @State private var chats: [ChatConversation] = []
    @State private var contacts: [ChatContact] = []
    @State private var organization: Organization?
    @State private var search = ""
    @State private var groups = false
    @State private var labelID = ""
    @State private var showContacts = false
    @State private var showNewChat = false
    @State private var showLabels = false
    @State private var newChat: ChatConversation?
    @State private var error: String?

    private var visible: [ChatConversation] {
        chats.filter { chat in
            chat.isGroup == groups && (search.isEmpty || chat.displayName.localizedCaseInsensitiveContains(search) || chat.remoteJid.contains(search)) &&
            (labelID.isEmpty || organization?.contacts.first(where: { $0.remoteJid == chat.remoteJid })?.labels?.contains(where: { $0.id == labelID }) == true)
        }
    }

    private func displayName(for chat: ChatConversation) -> String {
        organization?.contacts.first(where: { $0.remoteJid == chat.remoteJid })?.customName ?? chat.displayName
    }

    var body: some View {
        List {
            Picker("Tipo", selection: $groups) {
                Text("Contatos").tag(false)
                Text("Grupos").tag(true)
            }.pickerStyle(.segmented)
            if let labels = organization?.labels, !labels.isEmpty, !groups {
                Picker("Etiqueta", selection: $labelID) {
                    Text("Todas").tag("")
                    ForEach(labels) { Text($0.name).tag($0.id) }
                }
            }
            ForEach(visible) { chat in
                NavigationLink(value: chat) {
                    HStack(spacing: 12) {
                        AvatarView(name: chat.displayName, url: chat.profilePicUrl)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(displayName(for: chat))
                                .font(.headline).lineLimit(1)
                            Text(chat.remoteJid.components(separatedBy: "@").first ?? chat.remoteJid)
                                .font(.caption).foregroundStyle(.secondary).lineLimit(1)
                        }
                        Spacer()
                        if let unread = chat.unreadCount, unread > 0 {
                            Text("\(min(unread, 99))\(unread > 99 ? "+" : "")")
                                .font(.caption2.bold()).padding(6).background(.red, in: Circle()).foregroundStyle(.white)
                        }
                    }.padding(.vertical, 3)
                }
            }
        }
        .searchable(text: $search, prompt: "Buscar conversa")
        .navigationTitle(instance.name)
        .navigationDestination(for: ChatConversation.self) { chat in
            ChatDetailView(instance: instance, chat: chat, contacts: contacts, organization: organization)
        }
        .toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                Button("Contatos", systemImage: "person.crop.rectangle.stack") { showContacts = true }
                Button("Etiquetas", systemImage: "tag") { showLabels = true }
                Button("Nova conversa", systemImage: "square.and.pencil") { showNewChat = true }
            }
        }
        .sheet(isPresented: $showContacts) { ContactPickerView(instance: instance, contacts: $contacts, openChat: false) }
        .sheet(isPresented: $showNewChat) {
            ContactPickerView(instance: instance, contacts: $contacts, openChat: true) { contact in
                newChat = ChatConversation(id: contact.id, remoteJid: contact.remoteJid, pushName: contact.pushName,
                                           profilePicUrl: contact.profilePicUrl, unreadCount: 0)
            }
        }
        .navigationDestination(item: $newChat) { chat in
            ChatDetailView(instance: instance, chat: chat, contacts: contacts, organization: organization)
        }
        .sheet(isPresented: $showLabels) { LabelManagerView(instance: instance) }
        .onChange(of: showContacts) { _, open in if !open { Task { await load() } } }
        .onChange(of: showLabels) { _, open in if !open { Task { await load() } } }
        .refreshable { await load() }
        .task {
            await session.select(instance)
            await load()
            session.onMessage = { _ in Task { await loadChats() } }
            while !Task.isCancelled {
                try? await Task.sleep(for: .seconds(5))
                if !Task.isCancelled { await loadChats() }
            }
        }
        .alert("Erro", isPresented: Binding(get: { error != nil }, set: { if !$0 { error = nil } })) {
            Button("OK") { error = nil }
        } message: { Text(error ?? "") }
    }

    private func load() async {
        await loadChats()
        guard let api = session.api else { return }
        contacts = (try? await api.contacts(instance)) ?? []
        organization = try? await api.organization(instance)
    }

    private func loadChats() async {
        guard let api = session.api else { return }
        do { chats = try await api.chats(instance) }
        catch { self.error = error.localizedDescription }
    }
}

struct AvatarView: View {
    let name: String
    let url: String?

    var body: some View {
        AsyncImage(url: url.flatMap(URL.init(string:))) { image in image.resizable().scaledToFill() }
            placeholder: { Image(systemName: "person.crop.circle.fill").resizable().foregroundStyle(.secondary) }
            .frame(width: 42, height: 42).clipShape(Circle())
            .accessibilityLabel(name)
    }
}

struct ContactPickerView: View {
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var session: ChatSession
    let instance: ChatInstance
    @Binding var contacts: [ChatContact]
    let openChat: Bool
    var onOpen: ((ChatContact) -> Void)? = nil
    @State private var search = ""
    @State private var number = ""
    @State private var name = ""
    @State private var editing: ChatContact?
    @State private var organization: Organization?
    @State private var birthDate: Date = .now
    @State private var hasBirthDate = false
    @State private var selectedLabels: Set<String> = []
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("\(openChat ? "Iniciar conversa" : "Adicionar contato")") {
                    TextField("Telefone com DDI e DDD", text: $number).keyboardType(.phonePad)
                    TextField("Nome", text: $name)
                    if !openChat {
                        Toggle("Aniversário", isOn: $hasBirthDate)
                        if hasBirthDate { DatePicker("Data", selection: $birthDate, in: ...Date.now, displayedComponents: .date) }
                        if let labels = organization?.labels.filter({ $0.id != "__birthdays_today__" }) {
                            ForEach(labels) { label in
                                Toggle(label.name, isOn: Binding(
                                    get: { selectedLabels.contains(label.id) },
                                    set: { if $0 { selectedLabels.insert(label.id) } else { selectedLabels.remove(label.id) } }
                                ))
                            }
                        }
                    }
                    Button(editing == nil ? "Salvar" : "Atualizar") { Task { await save() } }
                        .disabled(number.filter(\.isNumber).count < 8 || (!openChat && name.isEmpty))
                }
                Section("Contatos") {
                    ForEach(contacts.filter { search.isEmpty || ($0.pushName ?? "").localizedCaseInsensitiveContains(search) || $0.remoteJid.contains(search) }) { contact in
                        HStack {
                            Button(contact.pushName ?? contact.remoteJid) {
                                if openChat { onOpen?(contact); dismiss() }
                                else { select(contact) }
                            }
                            Spacer()
                            if !openChat {
                                Button(role: .destructive) { Task { await remove(contact) } } label: { Image(systemName: "trash") }
                            }
                        }
                    }
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .searchable(text: $search)
            .navigationTitle(openChat ? "Nova conversa" : "Contatos")
            .toolbar { Button("Fechar") { dismiss() } }
        }
        .task { organization = try? await session.api?.organization(instance) }
    }

    private func select(_ contact: ChatContact) {
        editing = contact
        number = contact.remoteJid.components(separatedBy: "@").first ?? contact.remoteJid
        let saved = organization?.contacts.first(where: { $0.remoteJid == contact.remoteJid })
        name = saved?.customName ?? saved?.pushName ?? contact.pushName ?? ""
        selectedLabels = Set(saved?.labels?.filter { $0.id != "__birthdays_today__" }.map(\.id) ?? [])
        if let value = saved?.birthDate, let date = ISO8601DateFormatter().date(from: value) {
            birthDate = date
            hasBirthDate = true
        } else { hasBirthDate = false }
    }

    private func save() async {
        guard let api = session.api else { return }
        do {
            let saved = try await api.saveContact(instance, number: editing?.remoteJid ?? number.filter(\.isNumber), name: name.isEmpty ? number : name)
            if !openChat {
                let date = hasBirthDate ? birthDate.formatted(.iso8601.year().month().day().dateSeparator(.dash)) : nil
                try await api.updateContactOrganization(instance, contactID: saved.id, birthDate: date, labelIDs: Array(selectedLabels))
            }
            contacts = try await api.contacts(instance)
            organization = try? await api.organization(instance)
            if openChat { onOpen?(saved) }
            editing = nil
            number = ""
            name = ""
            dismiss()
        } catch { self.error = error.localizedDescription }
    }

    private func remove(_ contact: ChatContact) async {
        guard let api = session.api else { return }
        do {
            try await api.deleteContact(instance, jid: contact.remoteJid)
            contacts.removeAll { $0.id == contact.id }
        } catch { self.error = error.localizedDescription }
    }
}
