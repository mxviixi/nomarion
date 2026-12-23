import CoreGraphics
import Foundation
import ImageIO
import UniformTypeIdentifiers

guard CommandLine.arguments.count == 3 else {
  fputs("usage: clean-png-alpha input.png output.png\n", stderr)
  exit(2)
}

let inputURL = URL(fileURLWithPath: CommandLine.arguments[1]) as CFURL
let outputURL = URL(fileURLWithPath: CommandLine.arguments[2]) as CFURL
guard
  let source = CGImageSourceCreateWithURL(inputURL, nil),
  let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
else {
  fputs("could not read input image\n", stderr)
  exit(1)
}

let width = image.width
let height = image.height
let bytesPerRow = width * 4
var pixels = [UInt8](repeating: 0, count: height * bytesPerRow)
let colorSpace = CGColorSpaceCreateDeviceRGB()

pixels.withUnsafeMutableBytes { buffer in
  let context = CGContext(
    data: buffer.baseAddress,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!
  context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
}

var labels = [Int32](repeating: -1, count: width * height)
var components: [[Int]] = []

for start in 0..<(width * height) where labels[start] == -1 && pixels[start * 4 + 3] > 24 {
  let label = Int32(components.count)
  var members: [Int] = []
  var queue = [start]
  labels[start] = label
  var cursor = 0

  while cursor < queue.count {
    let index = queue[cursor]
    cursor += 1
    members.append(index)
    let x = index % width
    let y = index / width
    let neighbors = [
      x > 0 ? index - 1 : -1,
      x + 1 < width ? index + 1 : -1,
      y > 0 ? index - width : -1,
      y + 1 < height ? index + width : -1,
    ]

    for neighbor in neighbors where neighbor >= 0 {
      if labels[neighbor] == -1 && pixels[neighbor * 4 + 3] > 24 {
        labels[neighbor] = label
        queue.append(neighbor)
      }
    }
  }

  components.append(members)
}

guard let largest = components.enumerated().max(by: { $0.element.count < $1.element.count }) else {
  fputs("input image has no visible pixels\n", stderr)
  exit(1)
}

for index in 0..<(width * height) where labels[index] != Int32(largest.offset) {
  pixels[index * 4] = 0
  pixels[index * 4 + 1] = 0
  pixels[index * 4 + 2] = 0
  pixels[index * 4 + 3] = 0
}

let outputImage = pixels.withUnsafeMutableBytes { buffer in
  CGContext(
    data: buffer.baseAddress,
    width: width,
    height: height,
    bitsPerComponent: 8,
    bytesPerRow: bytesPerRow,
    space: colorSpace,
    bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
  )!.makeImage()!
}

guard let destination = CGImageDestinationCreateWithURL(outputURL, UTType.png.identifier as CFString, 1, nil) else {
  fputs("could not create output image\n", stderr)
  exit(1)
}
CGImageDestinationAddImage(destination, outputImage, nil)
guard CGImageDestinationFinalize(destination) else {
  fputs("could not write output image\n", stderr)
  exit(1)
}
