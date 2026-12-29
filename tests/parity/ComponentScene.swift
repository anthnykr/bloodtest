import SwiftUI

// Small pieces of app UI. Fixed heights keep text baselines observable even
// when the local font would otherwise resize the entire surrounding layout.
enum ComponentScene: String, CaseIterable, View {
    case connection, quietHours, actionBar, confirm, plainLabel
    case titlePair, departure, multiline, alignment, fixedType
    case clampedType, typeBranch, scheme, unread, currentStep
    case splitPane, compactBar, relativeBadge, timeline, meter

    private var navy: Color { Color(red: 0.052, green: 0.115, blue: 0.22) }
    private var sea: Color { Color(red: 0.024, green: 0.39, blue: 0.43) }
    private var gold: Color { Color(red: 1, green: 0.7, blue: 0.24) }

    var body: some View {
        switch self {
        case .connection:
            HStack(spacing: 14) {
                Circle().fill(gold).frame(width: 24, height: 24)
                Toggle("Connected", isOn: .constant(true))
            }.padding(.horizontal, 20).frame(width: 324, height: 74)
                .foregroundStyle(.white).background(navy).cornerRadius(20)
        case .quietHours:
            VStack(spacing: 18) {
                Toggle("Silent", isOn: .constant(false))
                Toggle("Reminders", isOn: .constant(true))
            }.frame(width: 260).padding(24).foregroundStyle(.white).background(sea).cornerRadius(16)
        case .actionBar:
            HStack(spacing: 16) {
                Button("Edit") {}.tint(sea)
                Spacer(minLength: 0)
                Button("Done") {}.tint(navy)
            }.buttonStyle(.borderedProminent).padding(.horizontal, 22)
        case .confirm:
            Button { } label: {
                Text("Continue").frame(maxWidth: .infinity)
            }.buttonStyle(.borderedProminent).tint(navy).padding(.horizontal, 36)
        case .plainLabel:
            Button { } label: {
                HStack(spacing: 12) {
                    Circle().fill(gold).frame(width: 32, height: 32)
                    Text("Open file").foregroundStyle(.white)
                    Spacer()
                    Rectangle().fill(.white).frame(width: 26, height: 4)
                }.padding(.horizontal, 18).frame(width: 252, height: 66).background(navy).cornerRadius(14)
            }.buttonStyle(.plain)
        case .titlePair:
            VStack(alignment: .leading, spacing: 6) {
                Text("Inbox").font(.largeTitle.bold())
                Text("No new items").font(.body)
            }.frame(width: 272, height: 112, alignment: .leading).padding(.horizontal, 20)
                .foregroundStyle(.white).background(navy)
        case .departure:
            HStack(spacing: 0) {
                Text("Platform 2").font(.headline)
                Spacer()
                Text("19:03").font(.title2)
            }.padding(.horizontal, 20).frame(height: 72).foregroundStyle(.white).background(sea)
                .padding(.horizontal, 18)
        case .multiline:
            Text("North exit\nSecond floor").multilineTextAlignment(.center)
                .frame(width: 234, height: 94).foregroundStyle(.white).background(navy).cornerRadius(18)
        case .alignment:
            Text("Total\n420 points").multilineTextAlignment(.trailing)
                .frame(width: 270, height: 98, alignment: .trailing).padding(.trailing, 22)
                .foregroundStyle(.white).background(sea)
        case .fixedType:
            HStack(spacing: 24) {
                Text("12").font(.system(size: 17))
                Text("12").font(.body)
            }.dynamicTypeSize(.xxxLarge).frame(width: 186, height: 80)
                .foregroundStyle(.white).background(navy).clipShape(Capsule())
        case .clampedType:
            Text("Limited").font(.body).dynamicTypeSize(...DynamicTypeSize.xxxLarge)
                .dynamicTypeSize(.accessibility3).frame(width: 226, height: 86)
                .foregroundStyle(.white).background(navy).cornerRadius(12)
        case .typeBranch:
            TypeIndicator().dynamicTypeSize(.accessibility1)
        case .scheme:
            SchemeIndicator().frame(width: 244, height: 82)
        case .unread:
            HStack(spacing: 12) {
                Circle().fill(sea).frame(width: 58, height: 58)
                    .overlay(alignment: .topTrailing) { Circle().fill(gold).frame(width: 18, height: 18) }
                Text("Messages").font(.headline)
                Spacer()
                Text("3").frame(width: 34, height: 34).background(sea).clipShape(Circle())
            }.frame(width: 272).padding(20).foregroundStyle(.white).background(navy).cornerRadius(24)
        case .currentStep:
            HStack(spacing: 8) {
                ForEach(0..<5) { i in
                    Capsule().fill(i == 1 ? gold : sea).frame(width: i == 1 ? 42 : 14, height: 14)
                }
            }.padding(16).background(navy, in: Capsule())
        case .splitPane:
            GeometryReader { proxy in
                HStack(spacing: 12) {
                    if proxy.size.width > 800 { sea.frame(width: 180) }
                    navy.overlay(alignment: .bottomLeading) { gold.frame(width: 90, height: 14) }
                }
            }.frame(height: 156).padding(.horizontal, 18)
        case .compactBar:
            GeometryReader { proxy in
                let compact = proxy.size.height < 400
                HStack(spacing: 12) {
                    Circle().fill(gold).frame(width: 32, height: 32)
                    if !compact { sea.frame(width: 144, height: 22) }
                    Spacer()
                    Circle().fill(.white).frame(width: 22, height: 22)
                }.padding(.horizontal, 18).frame(height: compact ? 48 : 86).background(navy)
            }.padding(12)
        case .relativeBadge:
            GeometryReader { proxy in
                Circle().fill(sea).frame(width: 96, height: 96)
                    .overlay { Circle().fill(navy).frame(width: 46, height: 46) }
                    .position(x: proxy.size.width * 0.7, y: proxy.size.height * 0.32)
            }
        case .timeline:
            HStack(alignment: .bottom, spacing: 8) {
                ForEach(0..<12) { i in
                    let level = CGFloat((i * 13 + i * i) % 17)
                    RoundedRectangle(cornerRadius: 5).fill(i == 7 ? gold : sea).frame(height: 24 + 7 * level)
                }
            }.padding(18).background(navy).cornerRadius(16).padding(.horizontal, 24)
        case .meter:
            GeometryReader { proxy in
                ZStack(alignment: .leading) {
                    Capsule().fill(navy)
                    Capsule().fill(sea).frame(width: proxy.size.width * 0.62)
                    Circle().fill(gold).frame(width: 24, height: 24).offset(x: proxy.size.width * 0.62 - 30)
                }
            }.frame(height: 36).padding(.horizontal, 26)
        }
    }
}

private struct TypeIndicator: View {
    @Environment(\.dynamicTypeSize) private var type
    var body: some View {
        VStack(spacing: 8) {
            if type.isAccessibilitySize { Color.indigo.frame(width: 180, height: 60) }
            Color.black.frame(width: 112, height: 22)
        }
    }
}

private struct SchemeIndicator: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        HStack(spacing: 0) {
            Color.primary
            if scheme == .light { Color.indigo }
        }
    }
}
