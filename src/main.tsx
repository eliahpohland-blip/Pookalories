import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import LiveUpdateManager from './components/LiveUpdateManager';
import './styles.css';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><><App /><LiveUpdateManager /></></React.StrictMode>,
);
