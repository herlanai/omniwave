import AppKit

// Finder positions the two 112 pt icons at (176, 224) and (496, 224).
let canvas = NSRect(x: 0, y: 0, width: 672, height: 414)
let wordmark = NSImage(contentsOfFile: "web/public/wordmark.svg")!
let output = URL(fileURLWithPath: CommandLine.arguments[1], isDirectory: true)

func ink(_ rgb: Int, _ alpha: CGFloat = 1) -> NSColor {
    NSColor(srgbRed: CGFloat(rgb >> 16) / 255, green: CGFloat((rgb >> 8) & 255) / 255,
            blue: CGFloat(rgb & 255) / 255, alpha: alpha)
}

func drawBackground() {
    let sky = NSGradient(colors: [ink(0xe5efff), ink(0xf8fbff), ink(0xecf3ff), ink(0xc8daff)])!
    sky.draw(in: canvas, angle: 86)
    let dawn = NSGradient(starting: ink(0xffdfc8), ending: ink(0xffdfc8, 0))!
    dawn.draw(fromCenter: CGPoint(x: 552, y: 426), radius: 0, toCenter: CGPoint(x: 552, y: 426), radius: 206, options: [])

    // Two crossing ridges, with fine parallel wave lines that follow the foreground.
    let back = NSBezierPath()
    back.move(to: .init(x: -2, y: 374))
    back.curve(to: .init(x: 674, y: 292), controlPoint1: .init(x: 272, y: 259), controlPoint2: .init(x: 376, y: 502))
    back.line(to: .init(x: 674, y: 416))
    back.line(to: .init(x: -2, y: 416))
    back.close()
    NSGradient(colors: [ink(0x91cfff, 0.3), ink(0xffffff, 0.48), ink(0x709cff, 0.68)])!.draw(in: back, angle: 0)
    for i in 0...16 {
        let d = CGFloat(i)
        let line = NSBezierPath()
        line.move(to: .init(x: -2, y: 315 + d * 6))
        line.curve(to: .init(x: 674, y: 367 + d * 4), controlPoint1: .init(x: 244, y: 480 - d * 2),
                   controlPoint2: .init(x: 418, y: 273 + d * 10))
        line.lineWidth = 0.85
        ink(0xffffff, 0.8 - 0.03 * d).setStroke()
        line.stroke()
        if i == 3 {
            line.line(to: .init(x: 674, y: 416))
            line.line(to: .init(x: -2, y: 416))
            line.close()
            NSGradient(colors: [ink(0x6496ff, 0.82), ink(0x8ddcff, 0.52), ink(0xffffff, 0.35), ink(0x567df9, 0.68)])!
                .draw(in: line, angle: 0)
        }
    }

    wordmark.draw(in: NSRect(x: 226, y: 52, width: 220, height: 35), from: .zero,
                  operation: .sourceOver, fraction: 1, respectFlipped: true, hints: nil)
    let label = NSAttributedString(string: "将 OmniWave 拖到「应用程序」", attributes: [
        .font: NSFont.systemFont(ofSize: 16, weight: .medium), .foregroundColor: ink(0x405579)
    ])
    label.draw(at: .init(x: ((canvas.width - label.size().width) / 2).rounded(), y: 103))

    // The waveform becomes the arrow. The app and folder themselves are native Finder items.
    let bars: [CGFloat] = [4, 8, 15, 29, 44, 21, 12, 26, 34, 17, 9, 5]
    for (i, height) in bars.enumerated() {
        ink(0x3565d2, 0.28 + CGFloat(i) * 0.06).setFill()
        NSBezierPath(roundedRect: .init(x: CGFloat(272 + i * 8), y: 224 - height / 2, width: 4, height: height),
                     xRadius: 2, yRadius: 2).fill()
    }
    let arrow = NSBezierPath()
    arrow.lineWidth = 4
    arrow.lineCapStyle = .round
    arrow.lineJoinStyle = .round
    arrow.move(to: .init(x: 370, y: 224))
    arrow.line(to: .init(x: 399, y: 224))
    arrow.move(to: .init(x: 388, y: 213))
    arrow.line(to: .init(x: 399, y: 224))
    arrow.line(to: .init(x: 388, y: 235))
    ink(0x3565d2).setStroke()
    arrow.stroke()
}

// Include both native resolutions in the DMG, so Finder can switch screens without resampling text.
for scale in 1...2 {
    let image = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(canvas.width) * scale,
        pixelsHigh: Int(canvas.height) * scale, bitsPerSample: 8, samplesPerPixel: 4,
        hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
    image.size = canvas.size
    NSGraphicsContext.saveGraphicsState()
    let ctx = NSGraphicsContext(bitmapImageRep: image)!.cgContext
    ctx.translateBy(x: 0, y: canvas.height)
    ctx.scaleBy(x: 1, y: -1)
    NSGraphicsContext.current = NSGraphicsContext(cgContext: ctx, flipped: true)
    drawBackground()
    NSGraphicsContext.restoreGraphicsState()
    try image.tiffRepresentation!.write(to: output.appendingPathComponent("wave-\(scale).tiff"))
}
