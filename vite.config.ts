import {defineConfig} from 'vite'
export default defineConfig({
  base:'./',
  build:{
    modulePreload:{
      // WebKit can reuse a failed modulepreload after reload. Let import()
      // request the optional legacy graph so a retry really fetches it.
      resolveDependencies(file,deps,{hostType}){
        return hostType==='js'&&/(^|\/)runtime-/.test(file)?[]:deps
      }
    },
    rollupOptions:{
      output:{
        manualChunks(id){
          // The Studio only needs a couple of constants from three/src.
          // Keep them out of the optional legacy WebGLRenderer chunk.
          if(id.includes('/node_modules/three/build/three.core.js'))return 'three-core'
          if(id.includes('/node_modules/three/build/'))return 'three-renderer'
          if(id.includes('/node_modules/@radix-ui/')||id.includes('/node_modules/@floating-ui/'))return 'ui-controls'
          if(/\/node_modules\/(react|react-dom|scheduler)\//.test(id))return 'react-runtime'
        }
      }
    }
  }
})
