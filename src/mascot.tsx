import React from 'react';
import ReactDOM from 'react-dom/client';
import { MascotApp } from './components/Mascot/MascotApp';
import './styles.css';

ReactDOM.createRoot(document.getElementById('mascot-root')!).render(
  <React.StrictMode>
    <MascotApp />
  </React.StrictMode>
);
