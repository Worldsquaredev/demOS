"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Apple,
  Code,
  FileText,
  ChevronLeft,
  ChevronRight,
  Copy,
  CheckCircle,
  Terminal,
  Package,
  Shield
} from "lucide-react";
import { useToast } from "@/components/ui/use-toast";

export default function ElectronMacDocumentation() {
  const { toast } = useToast();
  const [activeTab, setActiveTab] = useState("setup");
  
  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    toast({
      title: "Copied to clipboard",
      description: "The code has been copied to your clipboard.",
    });
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
      },
    },
  };

  const itemVariants = {
    hidden: { y: 20, opacity: 0 },
    visible: {
      y: 0,
      opacity: 1,
      transition: {
        duration: 0.5,
      },
    },
  };

  return (
    <div className="container mx-auto max-w-5xl px-4 py-12">
      <aside className="mb-8 rounded-xl border p-5" aria-label="Archived documentation">
        <strong>Archived historical example — not the current demOS desktop implementation.</strong>
        <p>This Electron experiment is not current setup guidance or a released macOS app. The current Windows test app uses Tauri 2 and a bundled local Node/Next server with signed records and peer sync. No current macOS build is available.</p>
      </aside>
      <div className="mb-8">
        <Button variant="outline" asChild>
          <Link href="/help">
            <ChevronLeft className="mr-2 h-4 w-4" />
            Back to Help
          </Link>
        </Button>
      </div>

      <motion.div
        initial="hidden"
        animate="visible"
        variants={containerVariants}
        className="space-y-8"
      >
        <motion.div variants={itemVariants} className="text-center mb-8">
          <div className="mx-auto mb-4 flex items-center justify-center w-20 h-20 rounded-full bg-primary/10">
            <Apple className="h-10 w-10 text-primary" />
          </div>
          <h1 className="text-4xl font-bold mb-4">Electron Integration for macOS</h1>
          <p className="text-xl text-muted-foreground max-w-3xl mx-auto">
            A comprehensive guide to wrapping the demOS web application in Electron for macOS
          </p>
        </motion.div>

        <Tabs 
          defaultValue="setup" 
          value={activeTab}
          onValueChange={setActiveTab}
          className="mb-12"
        >
          <TabsList className="grid grid-cols-4 w-full">
            <TabsTrigger value="setup">Setup</TabsTrigger>
            <TabsTrigger value="integration">Integration</TabsTrigger>
            <TabsTrigger value="building">Building</TabsTrigger>
            <TabsTrigger value="distribution">Distribution</TabsTrigger>
          </TabsList>

          <TabsContent value="setup" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Terminal className="h-5 w-5 mr-2 text-primary" />
                  Setting Up Your Development Environment
                </CardTitle>
                <CardDescription>
                  Prerequisites and initial setup for Electron development on macOS
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Prerequisites</h3>
                  <ul className="space-y-2 text-muted-foreground">
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Node.js 16 or later</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>npm or yarn package manager</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Xcode (for code signing and distribution)</span>
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Create a New Project</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('npx create-electron-app demOS-mac --template=nextjs')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>npx create-electron-app demOS-mac --template=nextjs</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This command creates a new Electron project with Next.js integration.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Install Dependencies</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('cd demOS-mac\nnpm install electron electron-builder concurrently wait-on')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>cd demOS-mac<br/>npm install electron electron-builder concurrently wait-on</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Install the necessary dependencies for Electron development and building.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Project Structure</h3>
                  <div className="bg-muted p-4 rounded-md">
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        demOS-mac/<br/>
                        ├── main/                  # Electron main process code<br/>
                        │   ├── main.js            # Entry point for Electron<br/>
                        │   ├── preload.js         # Preload script for secure IPC<br/>
                        │   └── protocol.js        # Custom protocol handler<br/>
                        ├── renderer/              # Next.js application<br/>
                        │   ├── pages/             # Next.js pages<br/>
                        │   ├── components/        # React components<br/>
                        │   └── public/            # Static assets<br/>
                        ├── resources/             # Application resources<br/>
                        ├── package.json           # Project configuration<br/>
                        └── next.config.js         # Next.js configuration
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This is the recommended project structure for a Next.js + Electron application.
                  </p>
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <div></div>
                <Button onClick={() => setActiveTab("integration")}>
                  Next: Integration
                  <ChevronRight className="ml-2 h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>

          <TabsContent value="integration" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Code className="h-5 w-5 mr-2 text-primary" />
                  Integrating demOS with Electron
                </CardTitle>
                <CardDescription>
                  Connect the demOS web application with Electron's main process
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Main Process Setup</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`const { app, BrowserWindow } = require('electron');
const path = require('path');
const isDev = process.env.NODE_ENV !== 'production';

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // In development, load from Next.js dev server
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    mainWindow.webContents.openDevTools();
  } else {
    // In production, load from static files
    mainWindow.loadFile(path.join(__dirname, '../renderer/out/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`const { app, BrowserWindow } = require('electron');
const path = require('path');
const isDev = process.env.NODE_ENV !== 'production';

let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  // In development, load from Next.js dev server
  if (isDev) {
    mainWindow.loadURL('http://localhost:3000');
    mainWindow.webContents.openDevTools();
  } else {
    // In production, load from static files
    mainWindow.loadFile(path.join(__dirname, '../renderer/out/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This is the main process file (main/main.js) that creates the Electron window and loads the Next.js application.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Preload Script</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  send: (channel, data) => {
    // whitelist channels
    const validChannels = ['toMain'];
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },
  receive: (channel, func) => {
    const validChannels = ['fromMain'];
    if (validChannels.includes(channel)) {
      // Deliberately strip event as it includes \`sender\` 
      ipcRenderer.on(channel, (event, ...args) => func(...args));
    }
  },
  invoke: (channel, data) => {
    const validChannels = ['dialog:openFile', 'dialog:saveFile'];
    if (validChannels.includes(channel)) {
      return ipcRenderer.invoke(channel, data);
    }
  }
});`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`const { contextBridge, ipcRenderer } = require('electron');

// Expose protected methods that allow the renderer process to use
// the ipcRenderer without exposing the entire object
contextBridge.exposeInMainWorld('electronAPI', {
  send: (channel, data) => {
    // whitelist channels
    const validChannels = ['toMain'];
    if (validChannels.includes(channel)) {
      ipcRenderer.send(channel, data);
    }
  },
  receive: (channel, func) => {
    const validChannels = ['fromMain'];
    if (validChannels.includes(channel)) {
      // Deliberately strip event as it includes \`sender\` 
      ipcRenderer.on(channel, (event, ...args) => func(...args));
    }
  },
  invoke: (channel, data) => {
    const validChannels = ['dialog:openFile', 'dialog:saveFile'];
    if (validChannels.includes(channel)) {
      return ipcRenderer.invoke(channel, data);
    }
  }
});`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    The preload script (main/preload.js) securely exposes Electron APIs to the renderer process.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Next.js Configuration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`module.exports = {
  output: 'export',
  distDir: 'renderer/out',
  images: {
    unoptimized: true
  }
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`module.exports = {
  output: 'export',
  distDir: 'renderer/out',
  images: {
    unoptimized: true
  }
}`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Configure Next.js (next.config.js) to export static files for Electron.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Package.json Scripts</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`"scripts": {
  "dev": "concurrently -k \\"npm run dev:next\\" \\"npm run dev:electron\\"",
  "dev:next": "next dev",
  "dev:electron": "wait-on http://localhost:3000 && electron .",
  "build": "next build && next export -o renderer/out",
  "start": "electron .",
  "dist": "npm run build && electron-builder"
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`"scripts": {
  "dev": "concurrently -k \\"npm run dev:next\\" \\"npm run dev:electron\\"",
  "dev:next": "next dev",
  "dev:electron": "wait-on http://localhost:3000 && electron .",
  "build": "next build && next export -o renderer/out",
  "start": "electron .",
  "dist": "npm run build && electron-builder"
}`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Add these scripts to package.json to run and build your application.
                  </p>
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button variant="outline" onClick={() => setActiveTab("setup")}>
                  <ChevronLeft className="mr-2 h-4 w-4" />
                  Back: Setup
                </Button>
                <Button onClick={() => setActiveTab("building")}>
                  Next: Building
                  <ChevronRight className="ml-2 h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>

          <TabsContent value="building" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Package className="h-5 w-5 mr-2 text-primary" />
                  Building for macOS
                </CardTitle>
                <CardDescription>
                  Compile and package your application for macOS
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Electron Builder Configuration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`"build": {
  "appId": "com.example.demOS",
  "productName": "demOS",
  "files": [
    "main/**/*",
    "renderer/out/**/*",
    "package.json"
  ],
  "directories": {
    "output": "dist"
  },
  "mac": {
    "target": ["dmg", "zip"],
    "category": "public.app-category.productivity",
    "icon": "resources/icon.icns",
    "hardenedRuntime": true,
    "gatekeeperAssess": false,
    "entitlements": "entitlements.plist",
    "entitlementsInherit": "entitlements.plist"
  }
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`"build": {
  "appId": "com.example.demOS",
  "productName": "demOS",
  "files": [
    "main/**/*",
    "renderer/out/**/*",
    "package.json"
  ],
  "directories": {
    "output": "dist"
  },
  "mac": {
    "target": ["dmg", "zip"],
    "category": "public.app-category.productivity",
    "icon": "resources/icon.icns",
    "hardenedRuntime": true,
    "gatekeeperAssess": false,
    "entitlements": "entitlements.plist",
    "entitlementsInherit": "entitlements.plist"
  }
}`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Add this configuration to your package.json file to configure electron-builder for macOS.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Creating macOS Icons</h3>
                  <p className="text-muted-foreground mb-4">
                    macOS requires .icns format for application icons. You can convert your icon using the following steps:
                  </p>
                  <ol className="space-y-2 text-muted-foreground list-decimal pl-5">
                    <li>Create a 1024x1024 PNG image for your icon</li>
                    <li>Use iconutil or an online converter to create an .icns file</li>
                    <li>Place the .icns file in the resources directory</li>
                  </ol>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Entitlements for macOS</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
    <true/>
    <key>com.apple.security.cs.allow-dyld-environment-variables</key>
    <true/>
  </dict>
</plist>`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
  <dict>
    <key>com.apple.security.cs.allow-jit</key>
    <true/>
    <key>com.apple.security.cs.allow-unsigned-executable-memory</key>
    <true/>
    <key>com.apple.security.cs.allow-dyld-environment-variables</key>
    <true/>
  </dict>
</plist>`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Create an entitlements.plist file in the root of your project with these contents.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Building the Application</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('npm run dist')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>npm run dist</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This command will build the Next.js application and package it with Electron for macOS.
                  </p>
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button variant="outline" onClick={() => setActiveTab("integration")}>
                  <ChevronLeft className="mr-2 h-4 w-4" />
                  Back: Integration
                </Button>
                <Button onClick={() => setActiveTab("distribution")}>
                  Next: Distribution
                  <ChevronRight className="ml-2 h-4 w-4" />
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>

          <TabsContent value="distribution" className="mt-6">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center">
                  <Shield className="h-5 w-5 mr-2 text-primary" />
                  Distribution and Code Signing
                </CardTitle>
                <CardDescription>
                  Prepare your application for distribution on macOS
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Code Signing</h3>
                  <p className="text-muted-foreground mb-4">
                    Code signing is essential for macOS applications to avoid security warnings and Gatekeeper blocks.
                  </p>
                  <ol className="space-y-2 text-muted-foreground list-decimal pl-5">
                    <li>Obtain an Apple Developer ID certificate from the Apple Developer Program</li>
                    <li>Add the certificate to your Keychain</li>
                    <li>Configure electron-builder to use your certificate</li>
                  </ol>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Code Signing Configuration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`"mac": {
  "target": ["dmg", "zip"],
  "category": "public.app-category.productivity",
  "icon": "resources/icon.icns",
  "hardenedRuntime": true,
  "gatekeeperAssess": false,
  "entitlements": "entitlements.plist",
  "entitlementsInherit": "entitlements.plist",
  "identity": "Developer ID Application: Your Company Name (XXXXXXXXXX)"
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`"mac": {
  "target": ["dmg", "zip"],
  "category": "public.app-category.productivity",
  "icon": "resources/icon.icns",
  "hardenedRuntime": true,
  "gatekeeperAssess": false,
  "entitlements": "entitlements.plist",
  "entitlementsInherit": "entitlements.plist",
  "identity": "Developer ID Application: Your Company Name (XXXXXXXXXX)"
}`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Update your electron-builder configuration with your Developer ID.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Notarization</h3>
                  <p className="text-muted-foreground mb-4">
                    Notarization is Apple's process of verifying that your application is free from malware.
                  </p>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`"mac": {
  "target": ["dmg", "zip"],
  "category": "public.app-category.productivity",
  "icon": "resources/icon.icns",
  "hardenedRuntime": true,
  "gatekeeperAssess": false,
  "entitlements": "entitlements.plist",
  "entitlementsInherit": "entitlements.plist",
  "identity": "Developer ID Application: Your Company Name (XXXXXXXXXX)",
  "notarize": {
    "teamId": "XXXXXXXXXX"
  }
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`"mac": {
  "target": ["dmg", "zip"],
  "category": "public.app-category.productivity",
  "icon": "resources/icon.icns",
  "hardenedRuntime": true,
  "gatekeeperAssess": false,
  "entitlements": "entitlements.plist",
  "entitlementsInherit": "entitlements.plist",
  "identity": "Developer ID Application: Your Company Name (XXXXXXXXXX)",
  "notarize": {
    "teamId": "XXXXXXXXXX"
  }
}`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Add notarization configuration to your electron-builder settings.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Auto Updates</h3>
                  <p className="text-muted-foreground mb-4">
                    Implement auto-updates to keep your application current.
                  </p>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`// In main.js
const { app, BrowserWindow, autoUpdater, dialog } = require('electron');

// Configure auto updater
const server = 'https://your-update-server.com';
const url = \`\${server}/update/\${process.platform}/\${app.getVersion()}\`;
autoUpdater.setFeedURL({ url });

// Check for updates
autoUpdater.checkForUpdates();

// Listen for update events
autoUpdater.on('update-downloaded', (event, releaseNotes, releaseName) => {
  // Notify the user
  const dialogOpts = {
    type: 'info',
    buttons: ['Restart', 'Later'],
    title: 'Application Update',
    message: process.platform === 'win32' ? releaseNotes : releaseName,
    detail: 'A new version has been downloaded. Restart the application to apply the updates.'
  };

  dialog.showMessageBox(dialogOpts).then((returnValue) => {
    if (returnValue.response === 0) autoUpdater.quitAndInstall();
  });
});`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        {`// In main.js
const { app, BrowserWindow, autoUpdater, dialog } = require('electron');

// Configure auto updater
const server = 'https://your-update-server.com';
const url = \`\${server}/update/\${process.platform}/\${app.getVersion()}\`;
autoUpdater.setFeedURL({ url });

// Check for updates
autoUpdater.checkForUpdates();

// Listen for update events
autoUpdater.on('update-downloaded', (event, releaseNotes, releaseName) => {
  // Notify the user
  const dialogOpts = {
    type: 'info',
    buttons: ['Restart', 'Later'],
    title: 'Application Update',
    message: process.platform === 'win32' ? releaseNotes : releaseName,
    detail: 'A new version has been downloaded. Restart the application to apply the updates.'
  };

  dialog.showMessageBox(dialogOpts).then((returnValue) => {
    if (returnValue.response === 0) autoUpdater.quitAndInstall();
  });
});`}
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Implement auto-updates in your main process file.
                  </p>
                </div>
              </CardContent>
              <CardFooter className="flex justify-between">
                <Button variant="outline" onClick={() => setActiveTab("building")}>
                  <ChevronLeft className="mr-2 h-4 w-4" />
                  Back: Building
                </Button>
                <Button asChild>
                  <Link href="/help">
                    Return to Help
                    <ChevronRight className="ml-2 h-4 w-4" />
                  </Link>
                </Button>
              </CardFooter>
            </Card>
          </TabsContent>
        </Tabs>
      </motion.div>
    </div>
  );
}