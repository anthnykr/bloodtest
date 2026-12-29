import SwiftUI

enum LayerScene: String, CaseIterable, View {
    case opposedOverlays, nestedBadge, overhangingBar, flexibleUnderline
    case cornerBackdrop, oversizedBackdrop, verticalBackplates
    case trailingMask, splitMask, translucentMask, intersectingMasks
    case croppedOffset, ellipticalWindow, punchedClip, clipThenOverlay
    case insetRings, shapedLayers
    case rotatedOffset, offsetRotation, scaledBadge, rotatedCrop
    case overlappingRow, tiedLayers, localStackOrder

    private var midnight: Color { Color(red: 0.09, green: 0.13, blue: 0.27) }
    private var lagoon: Color { Color(red: 0.04, green: 0.61, blue: 0.58) }
    private var saffron: Color { Color(red: 0.99, green: 0.72, blue: 0.15) }
    private var rose: Color { Color(red: 0.88, green: 0.19, blue: 0.34) }
    private var lilac: Color { Color(red: 0.62, green: 0.51, blue: 0.94) }

    var body: some View {
        switch self {
        case .opposedOverlays:
            midnight.frame(width: 274, height: 156)
                .overlay(alignment: .topTrailing) {
                    Circle().fill(saffron).frame(width: 88, height: 88).padding(12)
                }
                .overlay(alignment: .bottomLeading) {
                    lagoon.frame(width: 202, height: 64)
                }
        case .nestedBadge:
            RoundedRectangle(cornerRadius: 32).fill(lilac).frame(width: 246, height: 182)
                .overlay(alignment: .bottomTrailing) {
                    Capsule().fill(midnight).frame(width: 152, height: 70)
                        .overlay(alignment: .leading) {
                            Circle().fill(rose).frame(width: 46, height: 46).padding(12)
                        }
                        .offset(x: 22, y: 16)
                }
        case .overhangingBar:
            Ellipse().fill(lagoon).frame(width: 166, height: 212)
                .overlay(alignment: .topLeading) {
                    rose.frame(width: 232, height: 58).padding(.top, 34)
                }
                .padding(14).background(midnight)
        case .flexibleUnderline:
            RoundedRectangle(cornerRadius: 18).fill(midnight).frame(height: 138)
                .overlay(alignment: .bottom) {
                    HStack(spacing: 9) {
                        saffron.frame(width: 74)
                        lilac
                    }.frame(height: 26).padding(20)
                }
                .padding(.leading, 26).padding(.trailing, 54)
        case .cornerBackdrop:
            Capsule().fill(rose).frame(width: 186, height: 62)
                .padding(.leading, 68).padding(.bottom, 94)
                .background(alignment: .bottomLeading) {
                    Circle().fill(saffron).frame(width: 142, height: 142)
                }
                .background(midnight)
        case .oversizedBackdrop:
            lagoon.frame(width: 178, height: 114)
                .background(alignment: .topTrailing) {
                    RoundedRectangle(cornerRadius: 36).fill(lilac).frame(width: 264, height: 194)
                }
                .overlay(alignment: .bottomLeading) {
                    Circle().fill(midnight).frame(width: 86, height: 86).offset(x: -34, y: 24)
                }
        case .verticalBackplates:
            Capsule().fill(saffron).frame(width: 58)
                .padding(.leading, 62).padding(.trailing, 28).padding(.vertical, 36)
                .background(alignment: .topLeading) { lagoon.frame(width: 108, height: 132) }
                .background(alignment: .bottomTrailing) { rose.frame(width: 90, height: 104) }
                .background(midnight).padding(.top, 26).padding(.bottom, 48)
        case .trailingMask:
            HStack(spacing: 0) {
                lagoon
                lilac.frame(width: 94)
            }.frame(width: 282, height: 184)
                .mask(alignment: .bottomTrailing) {
                    Ellipse().fill(midnight).frame(width: 208, height: 114)
                }
                .background(saffron)
        case .splitMask:
            rose.frame(width: 252, height: 206)
                .overlay(alignment: .bottom) { midnight.frame(height: 72) }
                .mask {
                    HStack(alignment: .bottom, spacing: 18) {
                        Capsule().fill(lagoon).frame(width: 80)
                        Circle().fill(saffron).frame(width: 132, height: 132)
                    }
                }
        case .translucentMask:
            midnight.frame(height: 162)
                .mask {
                    HStack(spacing: 0) {
                        lagoon.opacity(0.35).frame(width: 78)
                        rose.opacity(0.72)
                        lilac.frame(width: 112)
                    }
                }
                .background(saffron).padding(.horizontal, 36)
        case .intersectingMasks:
            lagoon.frame(width: 270, height: 222)
                .overlay(alignment: .leading) { rose.frame(width: 118) }
                .mask(alignment: .topLeading) { Circle().fill(midnight).frame(width: 216, height: 216) }
                .mask(alignment: .bottomTrailing) { Capsule().fill(lilac).frame(width: 244, height: 146) }
        case .croppedOffset:
            HStack(spacing: 0) {
                lilac.frame(width: 118)
                midnight.frame(width: 166)
                saffron.frame(width: 88)
            }.frame(height: 196).offset(x: -24, y: 32)
                .frame(width: 252, height: 172).clipped().background(lagoon)
        case .ellipticalWindow:
            lagoon.frame(height: 206)
                .overlay(alignment: .topLeading) { rose.frame(width: 144, height: 134) }
                .overlay(alignment: .bottom) { midnight.frame(height: 62) }
                .clipShape(Ellipse()).padding(.horizontal, 34)
        case .punchedClip:
            lilac.frame(width: 264, height: 188)
                .overlay(alignment: .bottomTrailing) { midnight.frame(width: 186, height: 116) }
                .clipShape(Path { path in
                    path.addRect(CGRect(x: 0, y: 0, width: 264, height: 188))
                    path.addRect(CGRect(x: 38, y: 24, width: 124, height: 104))
                }, style: FillStyle(eoFill: true))
                .background(saffron)
        case .clipThenOverlay:
            midnight.frame(width: 268, height: 164)
                .overlay(alignment: .leading) { lagoon.frame(width: 92) }
                .clipShape(Capsule())
                .overlay(alignment: .topTrailing) { rose.frame(width: 102, height: 64) }
        case .insetRings:
            Ellipse().stroke(midnight, lineWidth: 18).frame(width: 278, height: 186)
                .overlay(alignment: .bottomLeading) {
                    Circle().stroke(rose, lineWidth: 24).frame(width: 132, height: 132)
                }
                .padding(16).background(saffron)
        case .shapedLayers:
            lilac.frame(width: 116, height: 88)
                .padding(.leading, 108).padding(.trailing, 32).padding(.vertical, 48)
                .background(midnight, in: RoundedRectangle(cornerRadius: 38))
                .overlay(lagoon.opacity(0.56), in: Ellipse())
        // Only the first translation rotates with its bar.
        case .rotatedOffset:
            midnight.frame(width: 266, height: 238)
                .overlay {
                    saffron.frame(width: 146, height: 52).offset(x: 38, y: -26)
                        .rotationEffect(.degrees(48))
                }
        case .offsetRotation:
            midnight.frame(width: 266, height: 238)
                .overlay {
                    saffron.frame(width: 146, height: 52).rotationEffect(.degrees(48))
                        .offset(x: 38, y: -26)
                }
        case .scaledBadge:
            Capsule().fill(lagoon).frame(width: 286, height: 152)
                .overlay(alignment: .trailing) {
                    Circle().fill(midnight).frame(width: 132, height: 132).padding(.trailing, 10)
                }
                .scaleEffect(0.72)
                .overlay(alignment: .bottomLeading) { rose.frame(width: 106, height: 48) }
                .background(lilac)
        case .rotatedCrop:
            VStack(spacing: 0) {
                saffron.frame(height: 68)
                midnight.frame(height: 106)
            }.frame(width: 312).rotationEffect(.degrees(-34))
                .frame(width: 228, height: 212).clipShape(RoundedRectangle(cornerRadius: 32))
                .background(rose)
        case .overlappingRow:
            HStack(alignment: .bottom, spacing: -56) {
                Circle().fill(rose).frame(width: 148, height: 148).zIndex(1)
                lagoon.frame(width: 128, height: 184)
                Capsule().fill(midnight).frame(width: 100, height: 122).zIndex(-1)
            }
        case .tiedLayers:
            ZStack(alignment: .topLeading) {
                lagoon.frame(width: 182, height: 122).zIndex(1.5)
                Circle().fill(saffron).frame(width: 154, height: 154).offset(x: 96, y: 24).zIndex(1.5)
                midnight.frame(width: 284, height: 198)
            }
        case .localStackOrder:
            ZStack {
                ZStack(alignment: .bottomTrailing) {
                    rose.frame(width: 136, height: 142).zIndex(8)
                    RoundedRectangle(cornerRadius: 30).fill(midnight).frame(width: 258, height: 202)
                }
                Capsule().fill(lilac).frame(width: 234, height: 74).offset(x: 40, y: 28).zIndex(1)
            }
        }
    }
}
