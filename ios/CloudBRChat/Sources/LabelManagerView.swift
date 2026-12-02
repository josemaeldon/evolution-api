import SwiftUI

struct LabelManagerView: View {
    @Environment(\.dismiss) private var dismiss
    @EnvironmentObject private var session: ChatSession
    let instance: ChatInstance
    @State private var labels: [ChatLabel] = []
    @State private var name = ""
    @State private var color = Color.blue
    @State private var error: String?

    var body: some View {
        NavigationStack {
            Form {
                Section("Nova etiqueta") {
                    TextField("Nome", text: $name)
                    ColorPicker("Cor", selection: $color)
                    Button("Adicionar") { Task { await add() } }.disabled(name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                Section("Etiquetas") {
                    ForEach(labels.filter { $0.id != "__birthdays_today__" }) { label in
                        HStack {
                            Circle().fill(Color(hex: label.color ?? "#2563eb")).frame(width: 12, height: 12)
                            Text(label.name)
                            Spacer()
                            Button(role: .destructive) { Task { await remove(label) } } label: { Image(systemName: "trash") }
                        }
                    }
                }
                if let error { Text(error).foregroundStyle(.red) }
            }
            .navigationTitle("Etiquetas")
            .toolbar { Button("Fechar") { dismiss() } }
            .task { labels = (try? await session.api?.organization(instance).labels) ?? [] }
        }
    }

    private func add() async {
        guard let api = session.api else { return }
        let ui = UIColor(color)
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        ui.getRed(&red, green: &green, blue: &blue, alpha: &alpha)
        let hex = String(format: "#%02X%02X%02X", Int(red * 255), Int(green * 255), Int(blue * 255))
        do {
            let label = try await api.createLabel(instance, name: name.trimmingCharacters(in: .whitespaces), color: hex)
            labels.append(label)
            name = ""
        } catch { self.error = error.localizedDescription }
    }

    private func remove(_ label: ChatLabel) async {
        do { try await session.api?.deleteLabel(instance, id: label.id); labels.removeAll { $0.id == label.id } }
        catch { self.error = error.localizedDescription }
    }
}

private extension Color {
    init(hex: String) {
        let value = Int(hex.replacingOccurrences(of: "#", with: ""), radix: 16) ?? 0x2563eb
        self.init(.sRGB, red: Double((value >> 16) & 255) / 255, green: Double((value >> 8) & 255) / 255, blue: Double(value & 255) / 255, opacity: 1)
    }
}
