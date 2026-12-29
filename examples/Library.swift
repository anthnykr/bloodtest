import SwiftUI

@main struct LibraryApp: App {
    var body: some Scene {
        WindowGroup { Library() }
    }
}

struct Library: View {
    @State private var books = Book.shelf

    var body: some View {
        NavigationStack {
            List {
                Section("Reading this month") {
                    VStack(alignment: .leading, spacing: 12) {
                        Label("\(pages) pages read", systemImage: "book.fill")
                            .font(.title2.bold())
                        ProgressView(value: Double(pages), total: 500)
                            .tint(.indigo)
                        Text("Monthly goal: 500 pages")
                            .font(.footnote).foregroundStyle(.secondary)
                    }.padding(.vertical, 6)
                }
                Section("On the shelf") {
                    ForEach(books.indices, id: \.self) { index in
                        NavigationLink {
                            ReadingLog(book: $books[index])
                        } label: {
                            BookRow(book: books[index])
                        }.accessibilityIdentifier(books[index].title)
                    }
                }
            }
            .accessibilityIdentifier("Shelf")
            .navigationTitle("Library")
        }
    }

    private var pages: Int { books.reduce(0) { $0 + $1.page } }
}

struct BookRow: View {
    let book: Book

    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                LinearGradient(colors: [book.color, book.color.opacity(0.65)],
                               startPoint: .bottomLeading, endPoint: .topTrailing)
                Image(systemName: book.symbol).foregroundStyle(.white).font(.title2)
            }.frame(width: 42, height: 56).cornerRadius(6)
            VStack(alignment: .leading, spacing: 5) {
                Text(book.title).font(.headline).lineLimit(1)
                Text("Page \(book.page) of 240").font(.subheadline).foregroundStyle(.secondary)
            }
            if book.favorite { Image(systemName: "heart.fill").foregroundStyle(.pink) }
        }
    }
}

struct ReadingLog: View {
    @Binding var book: Book
    @State private var showNote = false

    var body: some View {
        Form {
            Section("Reading progress") {
                BookRow(book: book)
                Stepper("Page \(book.page)", value: $book.page, in: 0...240)
                Toggle("Favorite", isOn: $book.favorite)
            }
            Section("Notebook") {
                Button { showNote = true } label: {
                    Label("Edit note", systemImage: "pencil")
                }
                Text(book.note.isEmpty ? "Keep a quote or a thought here to revisit next time you open the book." : book.note)
                    .foregroundStyle(.secondary)
            }
        }
        .navigationTitle(book.title)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(isPresented: $showNote) { NoteEditor(note: $book.note) }
    }
}

struct NoteEditor: View {
    @Environment(\.dismiss) private var dismiss
    @Binding var note: String

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Reading note").font(.title.bold())
            TextField("Your note", text: $note)
            Button("Done") { dismiss() }.buttonStyle(.borderedProminent).tint(.indigo)
            Spacer()
        }.padding(24)
    }
}

struct Book {
    let title: String, color: Color, symbol: String
    var page: Int = 0
    var favorite = false
    var note = ""

    static let shelf = [
        Book(title: "Night Signals", color: .indigo, symbol: "star", page: 112, favorite: true),
        Book(title: "A Quiet Atlas", color: .teal, symbol: "map", page: 84),
        Book(title: "The Last Hour", color: .orange, symbol: "clock", page: 36),
        Book(title: "Homeward", color: .pink, symbol: "house", page: 19),
        Book(title: "Open Books", color: .blue, symbol: "book", page: 5),
        Book(title: "Field Notes", color: .green, symbol: "pencil"),
        Book(title: "A Small Orbit", color: .purple, symbol: "circle"),
        Book(title: "Portraits", color: .orange, symbol: "person"),
        Book(title: "On the Record", color: .indigo, symbol: "play.fill"),
        Book(title: "Lost Coordinates", color: .teal, symbol: "map"),
        Book(title: "Paper Trails", color: .red, symbol: "bookmark")
    ]
}
