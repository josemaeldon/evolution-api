import Foundation

enum ChatAPIError: LocalizedError {
    case invalidURL, invalidResponse, unexpectedData(String), server(Int, String)

    var errorDescription: String? {
        switch self {
        case .invalidURL: return "Informe uma URL HTTPS válida do servidor."
        case .invalidResponse: return "Resposta inesperada do servidor."
        case .unexpectedData(let path): return "Não foi possível ler a resposta do servidor em \(path)."
        case .server(let code, let message): return "\(message) (HTTP \(code))"
        }
    }
}

final class ChatAPI {
    let baseURL: URL
    private let session: URLSession
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(baseURL: URL) {
        self.baseURL = baseURL
        let config = URLSessionConfiguration.default
        config.httpCookieStorage = .shared
        config.httpShouldSetCookies = true
        config.timeoutIntervalForRequest = 120
        session = URLSession(configuration: config)
    }

    private func request(_ path: String, method: String = "GET", body: JSONValue? = nil) throws -> URLRequest {
        guard baseURL.scheme == "https", let url = URL(string: path, relativeTo: baseURL)?.absoluteURL else {
            throw ChatAPIError.invalidURL
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if method != "GET" {
            var origin = URLComponents(url: baseURL, resolvingAgainstBaseURL: false)
            origin?.path = ""
            origin?.query = nil
            origin?.fragment = nil
            request.setValue(origin?.url?.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")), forHTTPHeaderField: "Origin")
        }
        if let body {
            request.httpBody = try encoder.encode(body)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        return request
    }

    func call<T: Decodable>(_ path: String, method: String = "GET", body: JSONValue? = nil) async throws -> T {
        let (data, response) = try await session.data(for: request(path, method: method, body: body))
        guard let http = response as? HTTPURLResponse else { throw ChatAPIError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else {
            let payload = try? decoder.decode(JSONValue.self, from: data)
            let message = payload?["message"]?.string ?? payload?["response"]?["message"]?.string ?? "Falha na requisição"
            throw ChatAPIError.server(http.statusCode, message)
        }
        do { return try decoder.decode(T.self, from: data) }
        catch is DecodingError { throw ChatAPIError.unexpectedData(path) }
    }

    func send(_ path: String, method: String = "POST", body: JSONValue? = nil) async throws {
        let (_, response) = try await session.data(for: request(path, method: method, body: body))
        guard let http = response as? HTTPURLResponse else { throw ChatAPIError.invalidResponse }
        guard (200..<300).contains(http.statusCode) else { throw ChatAPIError.server(http.statusCode, "Falha na requisição") }
    }

    private func instancePath(_ area: String, _ action: String, _ instance: ChatInstance) -> String {
        "/\(area)/\(action)/\(instance.name.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? instance.name)"
    }

    func login(email: String, password: String) async throws -> ManagerAccount {
        try await call("/saas/login", method: "POST", body: .object(["email": .string(email), "password": .string(password)]))
    }

    func me() async throws -> ManagerAccount { try await call("/saas/me") }
    func logout() async throws { try await send("/saas/logout") }
    func clearSessionCookie() {
        for cookie in HTTPCookieStorage.shared.cookies(for: baseURL) ?? [] where cookie.name == "cloudbr_manager_session" {
            HTTPCookieStorage.shared.deleteCookie(cookie)
        }
    }
    func instances() async throws -> [ChatInstance] { try await call("/instance/fetchInstances") }
    func chats(_ instance: ChatInstance) async throws -> [ChatConversation] {
        try await call(instancePath("chat", "findChats", instance), method: "POST", body: .object(["where": .object([:])]))
    }
    func contacts(_ instance: ChatInstance) async throws -> [ChatContact] {
        try await call(instancePath("chat", "findContacts", instance), method: "POST", body: .object(["where": .object([:])]))
    }
    func organization(_ instance: ChatInstance) async throws -> Organization {
        try await call("/saas/instance/\(instance.id)/organization?date=\(Date.now.formatted(.iso8601.year().month().day().dateSeparator(.dash)))")
    }
    func messages(_ instance: ChatInstance, jid: String, page: Int) async throws -> MessagesPage {
        let response: MessagesResponse = try await call(instancePath("chat", "findMessages", instance), method: "POST", body: .object([
            "where": .object(["key": .object(["remoteJid": .string(jid)])]), "offset": .number(30), "page": .number(Double(page))
        ]))
        return response.messages
    }
    func sendText(_ instance: ChatInstance, jid: String, text: String, quoted: ChatMessage?, signed: Bool) async throws {
        var body: [String: JSONValue] = ["number": .string(jid), "text": .string(text), "clientRequestId": .string(UUID().uuidString), "signMessage": .bool(signed)]
        if let quoted { body["quoted"] = .object(quoted.quoted) }
        try await send(instancePath("message", "sendText", instance), body: .object(body))
    }
    func sendMedia(_ instance: ChatInstance, jid: String, data: Data, mime: String, fileName: String, caption: String, quoted: ChatMessage?, signed: Bool) async throws {
        let kind = mime.components(separatedBy: "/").first ?? "document"
        var body: [String: JSONValue] = [
            "number": .string(jid), "clientRequestId": .string(UUID().uuidString),
            "mediatype": .string(["image", "video", "audio"].contains(kind) ? kind : "document"),
            "mimetype": .string(mime), "caption": .string(caption), "media": .string(data.base64EncodedString()),
            "fileName": .string(fileName), "signMessage": .bool(signed)
        ]
        if let quoted { body["quoted"] = .object(quoted.quoted) }
        try await send(instancePath("message", "sendMedia", instance), body: .object(body))
    }
    func sendVoice(_ instance: ChatInstance, jid: String, data: Data, quoted: ChatMessage?) async throws {
        var body: [String: JSONValue] = ["number": .string(jid), "audio": .string(data.base64EncodedString()), "clientRequestId": .string(UUID().uuidString)]
        if let quoted { body["quoted"] = .object(quoted.quoted) }
        try await send(instancePath("message", "sendWhatsAppAudio", instance), body: .object(body))
    }
    func react(_ instance: ChatInstance, message: ChatMessage, emoji: String) async throws {
        var key: [String: JSONValue] = ["id": .string(message.key.id), "remoteJid": .string(message.key.remoteJid), "fromMe": .bool(message.key.fromMe)]
        if let participant = message.key.participant { key["participant"] = .string(participant) }
        try await send(instancePath("message", "sendReaction", instance), body: .object(["key": .object(key), "reaction": .string(emoji)]))
    }
    func forward(_ instance: ChatInstance, message: ChatMessage, to number: String) async throws {
        try await send(instancePath("chat", "forwardMessage", instance), body: .object([
            "id": .string(message.key.id), "remoteJid": .string(message.key.remoteJid), "number": .string(number), "clientRequestId": .string(UUID().uuidString)
        ]))
    }
    func deleteMessage(_ instance: ChatInstance, message: ChatMessage) async throws {
        var body: [String: JSONValue] = ["id": .string(message.key.id), "fromMe": .bool(true), "remoteJid": .string(message.key.remoteJid)]
        if let participant = message.key.participant { body["participant"] = .string(participant) }
        try await send(instancePath("chat", "deleteMessageForEveryone", instance), method: "DELETE", body: .object(body))
    }
    func read(_ instance: ChatInstance, messages: [ChatMessage]) async throws {
        let keys = messages.map { .object(["id": .string($0.key.id), "fromMe": .bool(false), "remoteJid": .string($0.key.remoteJid)]) as JSONValue }
        guard !keys.isEmpty else { return }
        try await send(instancePath("chat", "markMessageAsRead", instance), body: .object(["readMessages": .array(keys)]))
    }
    func presence(_ instance: ChatInstance, jid: String, state: String) async throws {
        try await send(instancePath("chat", "sendPresence", instance), body: .object(["number": .string(jid), "presence": .string(state), "delay": .number(0)]))
    }
    func subscribePresence(_ instance: ChatInstance, jid: String) async throws {
        let normalized = jid.replacingOccurrences(of: "@c.us", with: "@s.whatsapp.net")
        try await send(instancePath("chat", "subscribePresence", instance), body: .object(["number": .string(normalized)]))
    }
    func saveContact(_ instance: ChatInstance, number: String, name: String) async throws -> ChatContact {
        try await call(instancePath("chat", "saveContact", instance), method: "POST", body: .object(["remoteJid": .string(number), "name": .string(name)]))
    }
    func deleteContact(_ instance: ChatInstance, jid: String) async throws {
        try await send(instancePath("chat", "deleteContact", instance), method: "DELETE", body: .object(["remoteJid": .string(jid)]))
    }
    func updateContactOrganization(_ instance: ChatInstance, contactID: String, birthDate: String?, labelIDs: [String]) async throws {
        try await send("/saas/instance/\(instance.id)/contacts/\(contactID)/organization", method: "PUT", body: .object([
            "birthDate": birthDate.map(JSONValue.string) ?? .null,
            "labelIds": .array(labelIDs.map(JSONValue.string))
        ]))
    }
    func createLabel(_ instance: ChatInstance, name: String, color: String) async throws -> ChatLabel {
        try await call("/saas/instance/\(instance.id)/labels", method: "POST", body: .object(["name": .string(name), "color": .string(color)]))
    }
    func deleteLabel(_ instance: ChatInstance, id: String) async throws {
        try await send("/saas/instance/\(instance.id)/labels/\(id)", method: "DELETE")
    }
    func deleteConversation(_ instance: ChatInstance, jid: String) async throws {
        try await send(instancePath("chat", "deleteConversation", instance), method: "DELETE", body: .object(["remoteJid": .string(jid)]))
    }
    func leaveGroup(_ instance: ChatInstance, jid: String, delete: Bool) async throws {
        try await send(instancePath("group", delete ? "deleteGroup" : "leaveGroup", instance), method: "DELETE", body: .object(["groupJid": .string(jid)]))
    }
    func media(_ instance: ChatInstance, message: ChatMessage) async throws -> JSONValue {
        try await call(instancePath("chat", "getBase64FromMediaMessage", instance), method: "POST", body: .object(["convertToMp4": .bool(message.type == "audioMessage"), "message": .object([
            "key": .object(["id": .string(message.key.id), "remoteJid": .string(message.key.remoteJid), "fromMe": .bool(message.key.fromMe)]),
            "message": message.message, "messageType": .string(message.type)
        ])]))
    }
}
