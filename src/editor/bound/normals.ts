// Area-weighted normals for the Studio's densely packed, indexed meshes.
// Read the live index (the cut edges are re-triangulated as paper bends).
// Accumulate directly into the resident attribute, preserving the splits
// between the printed faces and the edge walls.
export function writeNormals(position:Float32Array,index:Uint16Array,normal:Float32Array){
  normal.fill(0)
  for(let k=0;k<index.length;k+=3){
    const a=3*index[k],b=3*index[k+1],c=3*index[k+2]
    const ux=position[c]-position[b],uy=position[c+1]-position[b+1],uz=position[c+2]-position[b+2]
    const vx=position[a]-position[b],vy=position[a+1]-position[b+1],vz=position[a+2]-position[b+2]
    const x=uy*vz-uz*vy,y=uz*vx-ux*vz,z=ux*vy-uy*vx
    normal[a]+=x;normal[a+1]+=y;normal[a+2]+=z
    normal[b]+=x;normal[b+1]+=y;normal[b+2]+=z
    normal[c]+=x;normal[c+1]+=y;normal[c+2]+=z
  }
  for(let k=0;k<normal.length;k+=3){
    const x=normal[k],y=normal[k+1],z=normal[k+2]
    const inverse=1/(Math.sqrt(x*x+y*y+z*z)||1)
    normal[k]=x*inverse;normal[k+1]=y*inverse;normal[k+2]=z*inverse
  }
}
