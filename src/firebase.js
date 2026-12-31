import {initializeApp} from 'firebase/app';
import {getAuth} from 'firebase/auth';
import {getFirestore} from 'firebase/firestore';

// Values come from .env (local) or the host's environment variables (Render). See .env.example
const env=import.meta.env;
export const firebaseConfig={
  apiKey:env.VITE_FIREBASE_API_KEY,
  authDomain:env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId:env.VITE_FIREBASE_PROJECT_ID,
  appId:env.VITE_FIREBASE_APP_ID
};
export const isConfigured=Boolean(firebaseConfig.apiKey&&firebaseConfig.projectId);
const app=isConfigured?initializeApp(firebaseConfig):null;
export const auth=app?getAuth(app):null;
export const fs=app?getFirestore(app):null;
