import CoreGraphics
import Foundation
import ImageIO

// Keep the simulator PNG's sRGB transfer curve when downsampling from 3× to
// 2×. A gamma-only PNG changes dark colors when decoded by a browser.
let source = CGImageSourceCreateWithURL(URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL, nil)!
let screen = CGImageSourceCreateImageAtIndex(source, 0, nil)!
precondition(screen.width == 1206 && screen.height == 2622, "Use iPhone 17 Pro in portrait")
let crop = screen.cropping(to: CGRect(x: 123, y: 951, width: 960, height: 720))!
let context = CGContext(data: nil, width: 640, height: 480, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
context.interpolationQuality = .high
context.draw(crop, in: CGRect(x: 0, y: 0, width: 640, height: 480))
let output = CGImageDestinationCreateWithURL(URL(fileURLWithPath: CommandLine.arguments[2]) as CFURL, "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(output, context.makeImage()!, nil)
precondition(CGImageDestinationFinalize(output))
