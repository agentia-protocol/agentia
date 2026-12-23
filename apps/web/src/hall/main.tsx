import '@fontsource-variable/bricolage-grotesque/wght.css';
import { createRoot } from 'react-dom/client';
import { HallApp } from './app.tsx';
import '../style.css';
import './hall.css';

// a friend's link, or a word from a sign-in, belongs to the page with accounts on it
if (/^#(friend|problem)=/.test(location.hash)) location.replace(`/home${location.hash}`);
else createRoot(document.getElementById('root')!).render(<HallApp />);
