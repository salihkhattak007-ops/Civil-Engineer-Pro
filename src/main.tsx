import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import {initThemeClassFromStorage} from './services/themeMode.ts';

initThemeClassFromStorage();

createRoot(document.getElementById('root')!).render(<App />);
