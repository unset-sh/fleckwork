import Foundation
import Vision
let files=try FileManager.default.contentsOfDirectory(atPath:"cache").sorted()
for id in files {
 autoreleasepool {
  let url=URL(fileURLWithPath:"cache/"+id+"/image.jpg")
  let req=VNDetectFaceLandmarksRequest()
  req.usesCPUOnly=true
  do{
   try VNImageRequestHandler(url:url).perform([req])
   var result=[[[Double]]]()
   for face in req.results ?? [] {
    let b=face.boundingBox
    var entry=[[b.minX,1-b.maxY,b.width,b.height,CGFloat(face.confidence)].map{Double($0)}]
    for part in [face.landmarks?.leftEye,face.landmarks?.rightEye,face.landmarks?.nose,face.landmarks?.outerLips] {
     var points=[Double]()
     for p in part?.normalizedPoints ?? [] {
      points += [Double(b.minX+p.x*b.width),Double(1-b.minY-p.y*b.height)]
     }
     entry.append(points)
    }
    result.append(entry)
   }
   print(id,String(data:try JSONSerialization.data(withJSONObject:result),encoding:.utf8)!)
  } catch {print(id,"failed",error)}
 }
}
