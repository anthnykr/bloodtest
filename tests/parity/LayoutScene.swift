import SwiftUI

enum LayoutScene: String, CaseIterable, View {
    case topTines, leadingSteps, cornerFold, opposedStacks, interlockingBars
    case insetBands, paddingOrder, pulledSeam
    case expandingCorners, cappedBanner, splitPanes, splitRows
    case verticalStops, spacerBias, opposedMargins
    case coordinatePins, localOrigin, insetCoordinates, axisSwitch
    case staggeredGrid, elasticGrid, columnAnchors, mixedTracks, packedRows

    private var navy: Color { Color(red: 0.09, green: 0.18, blue: 0.34) }
    private var jade: Color { Color(red: 0.03, green: 0.61, blue: 0.52) }
    private var mango: Color { Color(red: 0.99, green: 0.66, blue: 0.15) }
    private var berry: Color { Color(red: 0.78, green: 0.18, blue: 0.39) }

    var body: some View {
        switch self {
        case .topTines:
            HStack(alignment: .top, spacing: 14) {
                jade.frame(width: 64, height: 118)
                VStack(spacing: 6) {
                    mango.frame(width: 38, height: 34)
                    berry.frame(width: 38, height: 156)
                }
                navy.frame(width: 92, height: 62)
            }
        case .leadingSteps:
            VStack(alignment: .leading, spacing: 8) {
                navy.frame(width: 126, height: 48)
                jade.frame(width: 178, height: 36).padding(.leading, 44)
                berry.frame(width: 152, height: 62).padding(.leading, 104)
                mango.frame(width: 86, height: 24).padding(.leading, 164)
            }
        case .cornerFold:
            ZStack(alignment: .bottomLeading) {
                navy.frame(width: 274, height: 66)
                jade.frame(width: 82, height: 194)
                mango.frame(width: 142, height: 32)
            }
        case .opposedStacks:
            HStack(spacing: 16) {
                VStack(alignment: .trailing, spacing: 12) {
                    navy.frame(width: 64, height: 44)
                    berry.frame(width: 128, height: 58)
                }
                mango.frame(width: 14, height: 204)
                VStack(alignment: .leading, spacing: 18) {
                    jade.frame(width: 116, height: 76)
                    navy.frame(width: 86, height: 38)
                    berry.frame(width: 46, height: 22)
                }
            }
        case .interlockingBars:
            HStack(alignment: .bottom, spacing: -24) {
                berry.frame(width: 92, height: 168)
                navy.frame(width: 132, height: 66)
                mango.frame(width: 64, height: 116)
                jade.frame(width: 78, height: 38)
            }
        case .insetBands:
            jade.frame(height: 68)
                .padding([.top, .trailing], 28).background(mango)
                .padding([.bottom, .leading], 46).background(navy)
                .padding(.leading, 18).padding(.trailing, 52)
        case .paddingOrder:
            VStack(alignment: .leading, spacing: 14) {
                berry.padding(.horizontal, 28).frame(width: 256, height: 62).background(navy)
                jade.frame(width: 256, height: 62).padding(.horizontal, 28).background(mango)
            }
        case .pulledSeam:
            VStack(alignment: .trailing, spacing: 0) {
                navy.frame(width: 262, height: 104).padding(.bottom, -32)
                mango.frame(width: 118, height: 92).padding(.trailing, 24)
                jade.frame(width: 198, height: 34)
            }
        case .expandingCorners:
            ZStack {
                navy.frame(width: 146, height: 76)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topTrailing)
                berry.frame(width: 78, height: 126)
                    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .bottomLeading)
            }.padding(.horizontal, 32).padding(.vertical, 48)
        case .cappedBanner:
            VStack(alignment: .leading, spacing: 12) {
                jade.frame(height: 32)
                navy.frame(height: 84).frame(maxWidth: 512)
                mango.frame(height: 46).frame(maxWidth: 228)
            }.padding(.horizontal, 36)
        case .splitPanes:
            HStack(alignment: .top, spacing: 16) {
                jade.frame(height: 138)
                navy.frame(width: 42, height: 192)
                berry.frame(height: 74)
            }.padding(.leading, 24).padding(.trailing, 48)
        case .splitRows:
            VStack(alignment: .trailing, spacing: 18) {
                mango.frame(width: 82)
                navy.frame(width: 178, height: 52)
                jade.frame(width: 126)
            }.padding(.top, 32).padding(.bottom, 66)
        case .verticalStops:
            VStack(alignment: .leading, spacing: 0) {
                berry.frame(width: 88, height: 56)
                Spacer(minLength: 24)
                navy.frame(width: 184, height: 32)
                Spacer(minLength: 24)
                jade.frame(width: 124, height: 72)
            }.padding(.vertical, 38)
        case .spacerBias:
            HStack(spacing: 0) {
                navy.frame(width: 46, height: 124)
                Spacer(minLength: 0)
                Spacer(minLength: 0)
                berry.frame(width: 76, height: 64)
                Spacer(minLength: 0)
                mango.frame(width: 32, height: 92)
            }.padding(.horizontal, 26)
        case .opposedMargins:
            VStack(spacing: 14) {
                HStack(spacing: 10) {
                    jade.frame(width: 116, height: 48)
                    navy.frame(width: 38, height: 48)
                    Spacer()
                }
                mango.frame(height: 16)
                HStack(spacing: 18) {
                    Spacer()
                    berry.frame(width: 62, height: 84)
                    navy.frame(width: 136, height: 84)
                }
            }.padding(.horizontal, 42)
        case .coordinatePins:
            GeometryReader { proxy in
                navy.frame(width: 114, height: 52)
                    .position(x: proxy.size.width * 0.24, y: proxy.size.height * 0.28)
                jade.frame(width: 52, height: 126)
                    .position(x: proxy.size.width * 0.73, y: proxy.size.height * 0.64)
                mango.frame(width: 86, height: 34)
                    .position(x: proxy.size.width * 0.42, y: proxy.size.height * 0.85)
            }
        case .localOrigin:
            HStack(spacing: 18) {
                berry.frame(width: 38, height: 166)
                ZStack {
                    navy
                    jade.frame(width: 128, height: 52).position(x: 84, y: 54)
                    mango.frame(width: 62, height: 96).position(x: 168, y: 122)
                }.frame(width: 224, height: 196)
            }
        case .insetCoordinates:
            GeometryReader { proxy in
                jade.frame(width: proxy.size.width * 0.58, height: 42)
                navy.frame(width: 36, height: proxy.size.height * 0.66)
                    .offset(x: proxy.size.width - 36, y: 18)
                berry.frame(width: proxy.size.width * 0.36, height: 74)
                    .position(x: proxy.size.width * 0.42, y: proxy.size.height - 37)
            }.padding(.leading, 62).padding(.trailing, 32).padding(.vertical, 54)
        case .axisSwitch:
            GeometryReader { proxy in
                if proxy.size.width > proxy.size.height {
                    HStack(alignment: .bottom, spacing: 20) {
                        mango.frame(width: 132, height: 112)
                        navy.frame(height: 64)
                        jade.frame(width: 76, height: 174)
                    }
                } else {
                    VStack(alignment: .leading, spacing: 20) {
                        mango.frame(width: 132, height: 112)
                        navy.frame(width: 64)
                        jade.frame(width: 76, height: 174)
                    }
                }
            }.padding(36)
        case .staggeredGrid:
            Grid(alignment: .trailing, horizontalSpacing: 18, verticalSpacing: 12) {
                GridRow(alignment: .top) {
                    jade.frame(width: 76, height: 92)
                    navy.frame(width: 126, height: 46)
                    mango.frame(width: 34, height: 66)
                }
                GridRow(alignment: .bottom) {
                    berry.frame(width: 48, height: 52)
                    mango.frame(width: 74, height: 106)
                    navy.frame(width: 68, height: 32)
                }
            }
        case .elasticGrid:
            Grid(alignment: .leading, horizontalSpacing: 12, verticalSpacing: 16) {
                GridRow {
                    navy.frame(width: 84, height: 58)
                    mango.frame(height: 58)
                    jade.frame(width: 48, height: 58)
                }
                GridRow {
                    berry.frame(width: 46, height: 36)
                    jade.frame(height: 36)
                    navy.frame(width: 96, height: 36)
                }
            }.padding(.horizontal, 30)
        case .columnAnchors:
            LazyVGrid(columns: [GridItem(.fixed(118), spacing: 12, alignment: .trailing),
                                GridItem(.fixed(96), spacing: 20, alignment: .leading),
                                GridItem(.fixed(72))], spacing: 14) {
                navy.frame(width: 66, height: 52)
                jade.frame(width: 88, height: 52)
                berry.frame(width: 42, height: 52)
                mango.frame(width: 112, height: 74)
                navy.frame(width: 46, height: 74)
            }.frame(width: 318)
        case .mixedTracks:
            LazyVGrid(columns: [GridItem(.flexible(minimum: 64, maximum: 166), spacing: 18),
                                GridItem(.fixed(58), spacing: 10),
                                GridItem(.flexible())], spacing: 12) {
                jade.frame(height: 48)
                mango.frame(height: 48)
                navy.frame(height: 48)
                berry.frame(height: 84)
                navy.frame(height: 84)
                jade.frame(height: 84)
            }.padding(.horizontal, 28)
        case .packedRows:
            LazyHGrid(rows: [GridItem(.adaptive(minimum: 96), spacing: 12)], spacing: 10) {
                ForEach(0..<13) { index in
                    (index % 3 == 0 ? berry : jade).frame(width: 52)
                }
            }.padding(.vertical, 28)
        }
    }
}
