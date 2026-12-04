import { Route, Routes } from 'react-router-dom';
import Admin from './pages/Admin';
import Display from './pages/Display';
import Home from './pages/Home';
import Join from './pages/Join';
import Lobby from './pages/Lobby';
import Participant from './pages/Participant';

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/join/:code?" element={<Join />} />
      <Route path="/lobby/:code" element={<Lobby />} />
      <Route path="/participant/:code" element={<Participant />} />
      <Route path="/display/:code?" element={<Display />} />
      <Route path="/admin" element={<Admin />} />
    </Routes>
  );
}
