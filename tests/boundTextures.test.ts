import {describe,expect,it} from 'vitest'
import {defaults,type BookConfig} from '../src/core/schema'
import {needsReprint} from '../src/editor/bound/textures'
import {sampleInk} from '../src/editor/bound/specimen'

function affected(previous:Partial<BookConfig>,changes:Partial<BookConfig>){
  const old={...defaults,...previous}
  const next={...old,...changes}
  return Array.from({length:old.pageCount+1},(_,i)=>i-1).filter(i=>needsReprint(old,next,i))
}

describe('printed face reuse at the same trim and stock',()=>{
  it('limits the title page and its ghost image to the first sheet',()=>{
    for(const change of [{title:'One'},{author:'Author'},{subtitle:'Stock'},{ornament:false}]){
      expect(affected({},change)).toEqual([0,1])
      expect(affected({pageBleed:0},change)).toEqual([0])
      expect(affected({pageImages:['image']},change)).toEqual([])
    }
  })
  it('invalidates only replaced or removed prints and their visible reverse faces',()=>{
    const pageImages=['a','b','c','d']
    expect(affected({pageImages},{pageImages:pageImages.slice()})).toEqual([])
    expect(affected({pageImages},{pageImages:['a','b','e','d']})).toEqual([2,3])
    expect(affected({pageImages},{pageImages:['a','b','c']})).toEqual([2,3])
    expect(affected({pageImages,pageBleed:0},{pageImages:['a','b','c']})).toEqual([3])
    expect(affected({pageImages},{pageImages:[]})).toEqual([0,1,2,3])
  })
  it('updates missing backs at the end of odd books without invalidating the flyleaf',()=>{
    expect(affected({pageCount:3},{pageCount:4})).toEqual([2])
    expect(affected({pageCount:4},{pageCount:3})).toEqual([2,3])
    expect(affected({pageCount:3,pageBleed:0},{pageCount:4})).toEqual([])
    expect(affected({pageCount:5},{pageBleed:0})).toEqual([0,1,2,3])
    // Removing page four also removes its impression on page three.
    expect(affected({pageCount:5},{pageCount:3})).toEqual([2,3,4])
    expect(affected({pageCount:5,pageBleed:0},{pageCount:3})).toEqual([3,4])
  })
  it('keeps template ink visible on dark and light paper',()=>{
    expect(sampleInk('#19232c')).toBe('#fff9e8')
    expect(sampleInk('#ffffff')).toBe('#24271f')
    expect(sampleInk(defaults.paperColor)).toBe('#24271f')
  })
})
