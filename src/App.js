import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import MainPage from "./pages/mainpage.js";
import LoginPage from "./pages/loginpage.js";
import NIHSSForm from "./pages/nihssform.js";
import SelectPatient from "./pages/selectpatients.js";
import Countdown from "./pages/countdown.js";
import NIHSS1B from "./pages/1BNIHSS.js";
import NIHSS1C from "./pages/NIHSS1C.js";
import './styles/App.css';

function App() {
  return (
    <Router>
      <Routes>
        <Route path="/" element={<MainPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/select" element={<SelectPatient />} />
        <Route path="/Countdown" element={<Countdown/>}/>
        <Route path="/nihss" element={<NIHSSForm />} />
        <Route path="/NIHSS1B" element={<NIHSS1B/>}/>
        <Route path="/NIHSS1C" element={<NIHSS1C/>}/>
      </Routes>
    </Router>
  );
}

export default App;