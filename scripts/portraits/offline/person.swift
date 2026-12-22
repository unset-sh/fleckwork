import Vision
import Foundation
import CoreImage
let ctx=CIContext(options:[.useSoftwareRenderer:true])
for id in CommandLine.arguments.dropFirst() {
 autoreleasepool {
 do {
 let req=VNGeneratePersonSegmentationRequest()
 req.qualityLevel = .accurate
 req.outputPixelFormat=kCVPixelFormatType_OneComponent8
 try VNImageRequestHandler(url:URL(fileURLWithPath:"cache/"+id+"/image.jpg")).perform([req])
 if let buf=req.results?.first?.pixelBuffer {
 let image=CIImage(cvPixelBuffer:buf)
 try ctx.writePNGRepresentation(of:image,to:URL(fileURLWithPath:"atelier/"+id+".png"),format:.L8,colorSpace:CGColorSpaceCreateDeviceGray())
 }
 }catch{print(error)}
 }
}
