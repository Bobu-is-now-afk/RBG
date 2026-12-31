// swift scripts/cake-textures.swift <source directory> <libwebp dylib> <harbour artwork>
// Project just the two product silhouettes into a clean texture atlas.
// The original phone frames are landscape, with the tins rotated 90 degrees.
// No source metadata, scales, surroundings or original files in public/.
import AppKit
import ImageIO

func texture(_ name: String, _ file: String, _ bounds: CGRect, _ shape: CGPath) throws {
    let source = URL(fileURLWithPath: CommandLine.arguments[1]).appendingPathComponent(file)
    let image = CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithURL(source as CFURL, nil)!, 0, nil)!
    precondition(image.width == 4000 && image.height == 3000)
    let scale = name.hasSuffix("-top") ? 4 : 2
    let context = CGContext(data: nil, width: Int(bounds.width)*scale, height: Int(bounds.height)*scale,
        bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name:CGColorSpace.sRGB)!,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    context.scaleBy(x: CGFloat(scale), y: -CGFloat(scale))
    context.translateBy(x: -bounds.minX, y: -bounds.maxY)
    context.addPath(shape)
    context.clip()
    context.concatenate(CGAffineTransform(a:0,b:1,c:1,d:0,tx:0,ty:0))
    context.interpolationQuality = .high
    context.draw(image, in: CGRect(x:0,y:0,width:800,height:600))
    try encode(context, "cake-" + name, 88)
}

func encode(_ context: CGContext, _ name: String, _ quality: Float) throws {
    typealias Encode = @convention(c) (UnsafeRawPointer, Int32, Int32, Int32, Float, UnsafeMutablePointer<UnsafeMutableRawPointer?>) -> Int
    let lib = dlopen(CommandLine.arguments[2], RTLD_NOW)!
    let webp = unsafeBitCast(dlsym(lib, "WebPEncodeRGBA"), to: Encode.self)
    var bytes: UnsafeMutableRawPointer?
    let count = webp(context.data!, Int32(context.width), Int32(context.height), Int32(context.bytesPerRow), quality, &bytes)
    precondition(count > 0)
    try Data(bytes: bytes!, count: count).write(to: URL(fileURLWithPath:"public/\(name).webp"))
}

let artwork = URL(fileURLWithPath:CommandLine.arguments[3])
let bg = CGImageSourceCreateImageAtIndex(CGImageSourceCreateWithURL(artwork as CFURL, nil)!, 0, nil)!
let poster = CGContext(data:nil,width:bg.width,height:bg.height,bitsPerComponent:8,bytesPerRow:0,
    space:CGColorSpace(name:CGColorSpace.sRGB)!,bitmapInfo:CGImageAlphaInfo.premultipliedLast.rawValue)!
poster.draw(bg, in:CGRect(x:0,y:0,width:bg.width,height:bg.height))
try encode(poster, "harbour", 78)

let p = CGMutablePath()
func start(_ x:CGFloat, _ y:CGFloat) { p.move(to:CGPoint(x:x,y:y)) }
func curve(_ a:CGFloat,_ b:CGFloat,_ c:CGFloat,_ d:CGFloat,_ x:CGFloat,_ y:CGFloat) {
    p.addCurve(to:CGPoint(x:x,y:y),control1:CGPoint(x:a,y:b),control2:CGPoint(x:c,y:d))
}
start(3,254)
curve(3,241,50,184,63,170)
curve(80,151,154,149,197,135)
curve(244,119,355,124,412,150)
curve(459,171,516,193,534,212)
curve(547,222,572,302,575,315)
curve(579,332,566,339,551,348)
curve(519,368,467,402,438,412)
curve(395,470,356,479,298,479)
curve(217,479,155,466,119,380)
curve(67,347,22,289,11,276)
curve(5,269,3,262,3,254)
p.closeSubpath()
try texture("large","20261231_180322.jpg",CGRect(x:0,y:120,width:580,height:364),p)
let q = CGMutablePath()
q.move(to:CGPoint(x:13,y:252))
q.addCurve(to:CGPoint(x:55,y:137),control1:CGPoint(x:18,y:231),control2:CGPoint(x:44,y:145))
q.addCurve(to:CGPoint(x:160,y:113),control1:CGPoint(x:69,y:117),control2:CGPoint(x:112,y:114))
q.addCurve(to:CGPoint(x:490,y:148),control1:CGPoint(x:355,y:113),control2:CGPoint(x:460,y:112))
q.addCurve(to:CGPoint(x:580,y:268),control1:CGPoint(x:513,y:173),control2:CGPoint(x:572,y:253))
q.addCurve(to:CGPoint(x:512,y:322),control1:CGPoint(x:597,y:302),control2:CGPoint(x:556,y:322))
q.addLine(to:CGPoint(x:470,y:385))
q.addCurve(to:CGPoint(x:138,y:398),control1:CGPoint(x:453,y:401),control2:CGPoint(x:273,y:399))
q.addCurve(to:CGPoint(x:80,y:323),control1:CGPoint(x:109,y:394),control2:CGPoint(x:99,y:367))
q.addCurve(to:CGPoint(x:13,y:252),control1:CGPoint(x:34,y:319),control2:CGPoint(x:3,y:287))
q.closeSubpath()
try texture("small","20261231_180333.jpg",CGRect(x:8,y:108,width:582,height:296),q)

// Tight bounds inside the edible surfaces in the overhead frame.
let roundTop = CGRect(x:371,y:79,width:138,height:106)
let smallTop = CGRect(x:287,y:486,width:175,height:122)
try texture("round-top","20261231_180330.jpg",roundTop,CGPath(ellipseIn:roundTop,transform:nil))
try texture("small-top","20261231_180330.jpg",smallTop,CGPath(roundedRect:smallTop,cornerWidth:21,cornerHeight:21,transform:nil))
