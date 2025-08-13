
import { useNavigate } from "react-router-dom";

export default function MainPage() {
  const navigate = useNavigate();
  return (
    <div className="container">
      <h1>NIHSS Stroke Assessment</h1>
      <button onClick={() => navigate("/login")}>Login</button>
    </div>
  );
}
