import {defineConfig} from '@playwright/test'

const preview=process.env.BOOK3D_PREVIEW==='1'
const port=preview?4174:4173
const baseURL='http://127.0.0.1:'+port
const executablePath=process.env.BOOK3D_CHROMIUM_EXECUTABLE
export default defineConfig({
  testDir:'./browser-tests',
  timeout:150000,
  workers:1,
  use:{
    baseURL,
    viewport:{width:1280,height:800},
    launchOptions:{
      ...(executablePath?{executablePath}:{}),
      args:process.env.BOOK3D_HARDWARE_GPU==='1'?[]:['--use-angle=swiftshader','--enable-unsafe-swiftshader']
    },
    screenshot:'only-on-failure'
  },
  webServer:{
    command:'npm run '+(preview?'preview':'dev')+' -- --host 127.0.0.1 --port '+port+' --strictPort',
    url:baseURL,
    reuseExistingServer:!process.env.CI
  }
})
