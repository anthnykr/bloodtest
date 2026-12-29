import SwiftUI

// Phone compositions exercise the space left between fixed and flexible rows.
enum ScreenScene: String, CaseIterable, View {
    case activity, player, boardingPass

    private var night: Color { Color(red: 0.065, green: 0.09, blue: 0.19) }
    private var grape: Color { Color(red: 0.35, green: 0.25, blue: 0.84) }
    private var lime: Color { Color(red: 0.72, green: 0.94, blue: 0.47) }
    private var sunset: Color { Color(red: 0.98, green: 0.46, blue: 0.29) }

    var body: some View {
        switch self {
        case .activity:
            VStack(alignment: .leading, spacing: 24) {
                Text("Activity").font(.largeTitle.bold())
                HStack {
                    Text("This week").font(.headline)
                    Spacer()
                    Text("36 km")
                }
                HStack(alignment: .bottom, spacing: 12) {
                    ForEach(0..<7) { day in
                        Capsule().fill(day == 4 ? lime : grape).frame(height: CGFloat([74, 156, 92, 118, 198, 86, 142][day]))
                    }
                }.padding(.vertical, 20)
                ForEach(0..<3) { index in
                    HStack(spacing: 14) {
                        Circle().fill(index == 0 ? lime : sunset).frame(width: 32, height: 32)
                        Text(["Run", "Hike", "Ride"][index])
                        Spacer()
                        Text(["17 km", "8 km", "11 km"][index])
                    }.frame(height: 50)
                }
                Spacer()
                Button { } label: { Text("Details").frame(maxWidth: .infinity) }
                    .buttonStyle(.borderedProminent).tint(grape)
            }.padding(28).foregroundStyle(.white).background(night)
        case .player:
            VStack(spacing: 22) {
                Text("Now playing").font(.headline)
                Spacer()
                ZStack {
                    LinearGradient(colors: [sunset, grape, night], startPoint: .topLeading, endPoint: .bottomTrailing)
                    ForEach(0..<5) { i in
                        Ellipse().stroke(.white, lineWidth: 5).frame(width: 144, height: 276)
                            .rotationEffect(.degrees(Double(i * 18 - 36)))
                    }
                    Circle().fill(lime).frame(width: 62, height: 62)
                }.frame(width: 322, height: 322).cornerRadius(24)
                Text("Daybreak").font(.title.bold())
                Text("Morning session")
                HStack(spacing: 0) { sunset.frame(width: 118); grape }.frame(height: 6).clipShape(Capsule())
                HStack(spacing: 44) {
                    Text("Back")
                    Circle().fill(.white).frame(width: 72, height: 72)
                        .overlay { HStack(spacing: 6) { night.frame(width: 8); night.frame(width: 8) }.frame(height: 26) }
                    Text("Next")
                }
                Spacer()
            }.padding(26).foregroundStyle(.white).background(night)
        case .boardingPass:
            VStack(alignment: .leading, spacing: 28) {
                Text("Boarding pass").font(.largeTitle.bold())
                VStack(alignment: .leading, spacing: 28) {
                    HStack {
                        Text("MEL")
                        Spacer()
                        Text("SYD")
                    }.font(.title.bold())
                    HStack(spacing: 0) {
                        Circle().frame(width: 22, height: 22)
                        Rectangle().frame(height: 3)
                        Circle().frame(width: 22, height: 22)
                    }.foregroundStyle(lime)
                    HStack { Text("07:45"); Spacer(); Text("09:10") }
                    Text("Gate 12   /   Seat 3A").font(.headline)
                }.padding(26).foregroundStyle(.white).background(grape).cornerRadius(28)
                Text("Monday, 12 June").font(.title2)
                Text("Boarding closes at 07:30")
                Spacer()
                HStack(spacing: 4) {
                    ForEach(0..<36) { i in night.frame(width: CGFloat(2 + i * 7 % 5)) }
                }.frame(height: 94).frame(maxWidth: .infinity)
            }.padding(26).foregroundStyle(night)
        }
    }
}
