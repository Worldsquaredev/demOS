"use client";

import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Smartphone,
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

export default function ReactNativeAndroidDocumentation() {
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
        <strong>Archived historical example — not the current demOS Android implementation.</strong>
        <p>The hosted email/password API and WebView wrapper below are historical examples, not current setup instructions. The current Android app uses Expo / React Native with a local signed-record node, device accounts and peer sync in packages/mobile.</p>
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
            <Smartphone className="h-10 w-10 text-primary" />
          </div>
          <h1 className="text-4xl font-bold mb-4">React Native Integration for Android</h1>
          <p className="text-xl text-muted-foreground max-w-3xl mx-auto">
            A comprehensive guide to integrating the demOS web application with React Native for Android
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
                  Prerequisites and initial setup for React Native development for Android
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
                      <span>JDK 11 or newer</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Android Studio with Android SDK</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Android SDK Platform 33 or newer</span>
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
                      onClick={() => copyToClipboard('npx create-react-native-app demOS-android')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>npx create-react-native-app demOS-android</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This command creates a new React Native project for Android.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Install Dependencies</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('cd demOS-android\nnpm install react-native-webview axios @react-navigation/native @react-navigation/stack')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>cd demOS-android<br/>npm install react-native-webview axios @react-navigation/native @react-navigation/stack</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Install the necessary dependencies for React Native development.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Project Structure</h3>
                  <div className="bg-muted p-4 rounded-md">
                    <pre className="text-sm overflow-x-auto">
                      <code>
                        demOS-android/<br/>
                        ├── android/               # Android native code<br/>
                        ├── ios/                   # iOS native code (not used for Android)<br/>
                        ├── src/                   # React Native source code<br/>
                        │   ├── api/               # API integration with demOS<br/>
                        │   ├── components/        # Reusable components<br/>
                        │   ├── screens/           # App screens<br/>
                        │   ├── navigation/        # Navigation configuration<br/>
                        │   └── utils/             # Utility functions<br/>
                        ├── App.js                 # Main application component<br/>
                        ├── package.json           # Project configuration<br/>
                        └── babel.config.js        # Babel configuration
                      </code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    This is the recommended project structure for a React Native application.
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
                  Integrating demOS with React Native
                </CardTitle>
                <CardDescription>
                  Connect the demOS web application with React Native
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">WebView Integration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`import React, { useState, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet, BackHandler } from 'react-native';
import { WebView } from 'react-native-webview';
import { useFocusEffect } from '@react-navigation/native';

const DemosWebView = () => {
  const [isLoading, setIsLoading] = useState(true);
  const webViewRef = useRef(null);

  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        if (webViewRef.current) {
          webViewRef.current.goBack();
          return true;
        }
        return false;
      };

      BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => BackHandler.removeEventListener('hardwareBackPress', onBackPress);
    }, [])
  );

  const handleWebViewNavigationStateChange = (newNavState) => {
    // Handle navigation state changes
    const { url } = newNavState;
    
    // Example: intercept specific URLs
    if (url.includes('logout')) {
      // Handle logout
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef}
        source={{ uri: 'https://demOS-app.com' }}
        onLoadStart={() => setIsLoading(true)}
        onLoadEnd={() => setIsLoading(false)}
        onNavigationStateChange={handleWebViewNavigationStateChange}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        scalesPageToFit={true}
        injectedJavaScript={\`
          // Inject any JavaScript needed for integration
          window.isReactNativeApp = true;
          true; // note: this is required, or you'll sometimes get silent failures
        \`}
        onMessage={(event) => {
          // Handle messages from web app
          const data = JSON.parse(event.nativeEvent.data);
          console.log('Message from WebView:', data);
        }}
      />
      {isLoading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#0000ff" />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
  },
});

export default DemosWebView;`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`import React, { useState, useRef } from 'react';
import { View, ActivityIndicator, StyleSheet, BackHandler } from 'react-native';
import { WebView } from 'react-native-webview';
import { useFocusEffect } from '@react-navigation/native';

const DemosWebView = () => {
  const [isLoading, setIsLoading] = useState(true);
  const webViewRef = useRef(null);

  useFocusEffect(
    React.useCallback(() => {
      const onBackPress = () => {
        if (webViewRef.current) {
          webViewRef.current.goBack();
          return true;
        }
        return false;
      };

      BackHandler.addEventListener('hardwareBackPress', onBackPress);
      return () => BackHandler.removeEventListener('hardwareBackPress', onBackPress);
    }, [])
  );

  const handleWebViewNavigationStateChange = (newNavState) => {
    // Handle navigation state changes
    const { url } = newNavState;
    
    // Example: intercept specific URLs
    if (url.includes('logout')) {
      // Handle logout
    }
  };

  return (
    <View style={styles.container}>
      <WebView
        ref={webViewRef}
        source={{ uri: 'https://demOS-app.com' }}
        onLoadStart={() => setIsLoading(true)}
        onLoadEnd={() => setIsLoading(false)}
        onNavigationStateChange={handleWebViewNavigationStateChange}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        startInLoadingState={true}
        scalesPageToFit={true}
        injectedJavaScript={\`
          // Inject any JavaScript needed for integration
          window.isReactNativeApp = true;
          true; // note: this is required, or you'll sometimes get silent failures
        \`}
        onMessage={(event) => {
          // Handle messages from web app
          const data = JSON.parse(event.nativeEvent.data);
          console.log('Message from WebView:', data);
        }}
      />
      {isLoading && (
        <View style={styles.loadingContainer}>
          <ActivityIndicator size="large" color="#0000ff" />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  loadingContainer: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.8)',
  },
});

export default DemosWebView;`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Create a WebView component (src/screens/DemosWebView.js) to load the demOS web application.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Navigation Setup</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import DemosWebView from '../screens/DemosWebView';
import SplashScreen from '../screens/SplashScreen';

const Stack = createStackNavigator();

const AppNavigator = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Splash">
        <Stack.Screen 
          name="Splash" 
          component={SplashScreen} 
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="demOS" 
          component={DemosWebView} 
          options={{ 
            title: 'demOS',
            headerStyle: {
              backgroundColor: '#4a90e2',
            },
            headerTintColor: '#fff',
            headerTitleStyle: {
              fontWeight: 'bold',
            },
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default AppNavigator;`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createStackNavigator } from '@react-navigation/stack';
import DemosWebView from '../screens/DemosWebView';
import SplashScreen from '../screens/SplashScreen';

const Stack = createStackNavigator();

const AppNavigator = () => {
  return (
    <NavigationContainer>
      <Stack.Navigator initialRouteName="Splash">
        <Stack.Screen 
          name="Splash" 
          component={SplashScreen} 
          options={{ headerShown: false }}
        />
        <Stack.Screen 
          name="demOS" 
          component={DemosWebView} 
          options={{ 
            title: 'demOS',
            headerStyle: {
              backgroundColor: '#4a90e2',
            },
            headerTintColor: '#fff',
            headerTitleStyle: {
              fontWeight: 'bold',
            },
          }}
        />
      </Stack.Navigator>
    </NavigationContainer>
  );
};

export default AppNavigator;`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Create a navigation setup (src/navigation/AppNavigator.js) for your application.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">API Integration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`import axios from 'axios';

const API_BASE_URL = 'https://api.demOS-app.com';

// Create axios instance with base configuration
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add request interceptor for authentication
api.interceptors.request.use(
  async (config) => {
    // Get token from storage
    const token = await AsyncStorage.getItem('auth_token');
    
    if (token) {
      config.headers.Authorization = \`Bearer \${token}\`;
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// API methods
export const authAPI = {
  login: (email, password) => api.post('/auth/login', { email, password }),
  register: (userData) => api.post('/auth/register', userData),
  logout: () => api.post('/auth/logout'),
};

export const proposalsAPI = {
  getProposals: (params) => api.get('/initiatives', { params }),
  getProposal: (id) => api.get(\`/initiatives/\${id}\`),
  createProposal: (data) => api.post('/initiatives', data),
  updateProposal: (id, data) => api.put(\`/initiatives/\${id}\`, data),
  deleteProposal: (id) => api.delete(\`/initiatives/\${id}\`),
};

export const surveysAPI = {
  getSurveys: (params) => api.get('/polls', { params }),
  getSurvey: (id) => api.get(\`/polls/\${id}\`),
  submitSurveyResponse: (id, data) => api.post(\`/polls/\${id}/responses\`, data),
};

export default api;`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`import axios from 'axios';

const API_BASE_URL = 'https://api.demOS-app.com';

// Create axios instance with base configuration
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Add request interceptor for authentication
api.interceptors.request.use(
  async (config) => {
    // Get token from storage
    const token = await AsyncStorage.getItem('auth_token');
    
    if (token) {
      config.headers.Authorization = \`Bearer \${token}\`;
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// API methods
export const authAPI = {
  login: (email, password) => api.post('/auth/login', { email, password }),
  register: (userData) => api.post('/auth/register', userData),
  logout: () => api.post('/auth/logout'),
};

export const proposalsAPI = {
  getProposals: (params) => api.get('/initiatives', { params }),
  getProposal: (id) => api.get(\`/initiatives/\${id}\`),
  createProposal: (data) => api.post('/initiatives', data),
  updateProposal: (id, data) => api.put(\`/initiatives/\${id}\`, data),
  deleteProposal: (id) => api.delete(\`/initiatives/\${id}\`),
};

export const surveysAPI = {
  getSurveys: (params) => api.get('/polls', { params }),
  getSurvey: (id) => api.get(\`/polls/\${id}\`),
  submitSurveyResponse: (id, data) => api.post(\`/polls/\${id}/responses\`, data),
};

export default api;`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Create an API integration file (src/api/index.js) to interact with the demOS API.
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
                  Building for Android
                </CardTitle>
                <CardDescription>
                  Compile and package your application for Android
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Android Configuration</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`// android/app/build.gradle
android {
    defaultConfig {
        applicationId "com.example.demOS"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0.0"
    }
    signingConfigs {
        release {
            if (project.hasProperty('MYAPP_UPLOAD_STORE_FILE')) {
                storeFile file(MYAPP_UPLOAD_STORE_FILE)
                storePassword MYAPP_UPLOAD_STORE_PASSWORD
                keyAlias MYAPP_UPLOAD_KEY_ALIAS
                keyPassword MYAPP_UPLOAD_KEY_PASSWORD
            }
        }
    }
    buildTypes {
        release {
            minifyEnabled enableProguardInReleaseBuilds
            proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"
            signingConfig signingConfigs.release
        }
    }
}`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`// android/app/build.gradle
android {
    defaultConfig {
        applicationId "com.example.demOS"
        minSdkVersion rootProject.ext.minSdkVersion
        targetSdkVersion rootProject.ext.targetSdkVersion
        versionCode 1
        versionName "1.0.0"
    }
    signingConfigs {
        release {
            if (project.hasProperty('MYAPP_UPLOAD_STORE_FILE')) {
                storeFile file(MYAPP_UPLOAD_STORE_FILE)
                storePassword MYAPP_UPLOAD_STORE_PASSWORD
                keyAlias MYAPP_UPLOAD_KEY_ALIAS
                keyPassword MYAPP_UPLOAD_KEY_PASSWORD
            }
        }
    }
    buildTypes {
        release {
            minifyEnabled enableProguardInReleaseBuilds
            proguardFiles getDefaultProguardFile("proguard-android.txt"), "proguard-rules.pro"
            signingConfig signingConfigs.release
        }
    }
}`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Configure your Android build settings in the build.gradle file.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">App Icons</h3>
                  <p className="text-muted-foreground mb-4">
                    Android requires icons in various sizes. You can generate them using Android Studio or online tools:
                  </p>
                  <ol className="space-y-2 text-muted-foreground list-decimal pl-5">
                    <li>Create a high-resolution icon (1024x1024 PNG)</li>
                    <li>Use Android Studio's Image Asset Studio to generate all required sizes</li>
                    <li>Place the generated icons in the android/app/src/main/res directory</li>
                  </ol>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Creating a Keystore</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('keytool -genkeypair -v -storetype PKCS12 -keystore my-release-key.keystore -alias my-key-alias -keyalg RSA -keysize 2048 -validity 10000')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>keytool -genkeypair -v -storetype PKCS12 -keystore my-release-key.keystore -alias my-key-alias -keyalg RSA -keysize 2048 -validity 10000</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Generate a keystore file for signing your Android application.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Gradle Properties</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`# android/gradle.properties
MYAPP_UPLOAD_STORE_FILE=my-release-key.keystore
MYAPP_UPLOAD_KEY_ALIAS=my-key-alias
MYAPP_UPLOAD_STORE_PASSWORD=*****
MYAPP_UPLOAD_KEY_PASSWORD=*****`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`# android/gradle.properties
MYAPP_UPLOAD_STORE_FILE=my-release-key.keystore
MYAPP_UPLOAD_KEY_ALIAS=my-key-alias
MYAPP_UPLOAD_STORE_PASSWORD=*****
MYAPP_UPLOAD_KEY_PASSWORD=*****`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Add your keystore information to the gradle.properties file.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Building the APK</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('cd android && ./gradlew assembleRelease')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>cd android && ./gradlew assembleRelease</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Build a release APK for your Android application.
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
                  Distribution on Google Play
                </CardTitle>
                <CardDescription>
                  Prepare your application for distribution on the Google Play Store
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-6">
                <div>
                  <h3 className="text-lg font-medium mb-2">Google Play Console Setup</h3>
                  <p className="text-muted-foreground mb-4">
                    To distribute your app on Google Play, you need to:
                  </p>
                  <ol className="space-y-2 text-muted-foreground list-decimal pl-5">
                    <li>Create a Google Play Developer account ($25 one-time fee)</li>
                    <li>Set up your app in the Google Play Console</li>
                    <li>Prepare store listing information (screenshots, descriptions, etc.)</li>
                    <li>Configure content rating and pricing</li>
                  </ol>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">Creating an App Bundle</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard('cd android && ./gradlew bundleRelease')}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>cd android && ./gradlew bundleRelease</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Create an Android App Bundle (AAB) for Google Play distribution.
                  </p>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">App Signing by Google Play</h3>
                  <p className="text-muted-foreground mb-4">
                    Google Play offers app signing, which provides enhanced security:
                  </p>
                  <ul className="space-y-2 text-muted-foreground">
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Google manages and protects your app's signing key</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>You can upload your app using an upload key</span>
                    </li>
                    <li className="flex items-start">
                      <CheckCircle className="h-4 w-4 text-green-500 mr-2 flex-shrink-0 mt-0.5" />
                      <span>Required for Android App Bundles</span>
                    </li>
                  </ul>
                </div>

                <div>
                  <h3 className="text-lg font-medium mb-2">In-App Updates</h3>
                  <div className="relative bg-muted p-4 rounded-md">
                    <Button 
                      variant="ghost" 
                      size="icon" 
                      className="absolute top-2 right-2"
                      onClick={() => copyToClipboard(`import React, { useEffect, useState } from 'react';
import { View, Text, Button, StyleSheet } from 'react-native';
import { InAppUpdate } from 'react-native-in-app-update';

const UpdateManager = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  
  useEffect(() => {
    checkForUpdates();
  }, []);
  
  const checkForUpdates = async () => {
    try {
      const result = await InAppUpdate.checkNeedsUpdate();
      if (result.shouldUpdate) {
        setUpdateAvailable(true);
      }
    } catch (error) {
      console.error('Error checking for updates:', error);
    }
  };
  
  const startUpdate = async () => {
    try {
      await InAppUpdate.startUpdate();
    } catch (error) {
      console.error('Error starting update:', error);
    }
  };
  
  return (
    <View style={styles.container}>
      {updateAvailable && (
        <View style={styles.updateContainer}>
          <Text style={styles.updateText}>A new version is available!</Text>
          <Button title="Update Now" onPress={startUpdate} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  updateContainer: {
    backgroundColor: '#f0f0f0',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#ddd',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  updateText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
});

export default UpdateManager;`)}
                    >
                      <Copy className="h-4 w-4" />
                    </Button>
                    <pre className="text-sm overflow-x-auto">
                      <code>{`import React, { useEffect, useState } from 'react';
import { View, Text, Button, StyleSheet } from 'react-native';
import { InAppUpdate } from 'react-native-in-app-update';

const UpdateManager = () => {
  const [updateAvailable, setUpdateAvailable] = useState(false);
  
  useEffect(() => {
    checkForUpdates();
  }, []);
  
  const checkForUpdates = async () => {
    try {
      const result = await InAppUpdate.checkNeedsUpdate();
      if (result.shouldUpdate) {
        setUpdateAvailable(true);
      }
    } catch (error) {
      console.error('Error checking for updates:', error);
    }
  };
  
  const startUpdate = async () => {
    try {
      await InAppUpdate.startUpdate();
    } catch (error) {
      console.error('Error starting update:', error);
    }
  };
  
  return (
    <View style={styles.container}>
      {updateAvailable && (
        <View style={styles.updateContainer}>
          <Text style={styles.updateText}>A new version is available!</Text>
          <Button title="Update Now" onPress={startUpdate} />
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
  },
  updateContainer: {
    backgroundColor: '#f0f0f0',
    padding: 10,
    borderTopWidth: 1,
    borderTopColor: '#ddd',
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  updateText: {
    fontSize: 14,
    fontWeight: 'bold',
  },
});

export default UpdateManager;`}</code>
                    </pre>
                  </div>
                  <p className="text-sm text-muted-foreground mt-2">
                    Implement in-app updates to keep your application current.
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