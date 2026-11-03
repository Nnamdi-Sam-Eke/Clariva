import { initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getStorage } from 'firebase/storage';
import { getFunctions } from 'firebase/functions';

// Clariva Firebase project (web app)
const firebaseConfig = {
  apiKey: 'AIzaSyANEsP49yOWOJJ8Q2z2SFQcjYGunTlPkeA',
  authDomain: 'clariva-35369.firebaseapp.com',
  projectId: 'clariva-35369',
  storageBucket: 'clariva-35369.firebasestorage.app',
  messagingSenderId: '970429667224',
  appId: '1:970429667224:web:01d9b36f01cfdf64467ded',
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);
export const db = getFirestore(app);
export const storage = getStorage(app);
export const functions = getFunctions(app);
export default app;
