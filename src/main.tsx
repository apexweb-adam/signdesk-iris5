import '@fontsource-variable/atkinson-hyperlegible-next/index.css';
import './styles.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import { SecondScreen } from './components/SecondScreen.tsx';

const secondScreen = new URLSearchParams(location.search).get('screen') === 'customer';
createRoot(document.getElementById('root')!).render(<StrictMode>{secondScreen ? <SecondScreen /> : <App />}</StrictMode>);
