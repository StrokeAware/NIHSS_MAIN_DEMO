import React, { useEffect, useState } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useNavigate } from "react-router-dom";
import './countdown.css';

function Countdown() {
  const { state } = useLocation();
  const navigate = useNavigate();
  const [timeLeft, setTimeLeft] = useState({ 
    hours: 0, 
    minutes: 0, 
    seconds: 0,
    totalSeconds: 0
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [assessmentComplete, setAssessmentComplete] = useState(false);

  useEffect(() => {
    if (!state) {
      setError('No patient data found. Please start assessment again.');
      setLoading(false);
      return;
    }

    try {
      const rtpaStartTime = new Date(state.rtpa.startTime);
      const nextAssessmentTime = new Date(state.assessment.nextAssessmentTime);

      const updateCountdown = () => {
        const now = new Date();
        const diff = (nextAssessmentTime - now) / 1000; // difference in seconds
        
        if (diff <= 0) {
          setTimeLeft({ hours: 0, minutes: 0, seconds: 0, totalSeconds: 0 });
          setAssessmentComplete(true);
          navigate("/NIHSS1B", { state }); // Automatically navigate when time is up
          return;
        }

        const hours = Math.floor(diff / 3600);
        const minutes = Math.floor((diff % 3600) / 60);
        const seconds = Math.floor(diff % 60);

        setTimeLeft({ 
          hours,
          minutes, 
          seconds,
          totalSeconds: diff
        });
      };

      updateCountdown();
      const interval = setInterval(updateCountdown, 1000);
      setLoading(false);

      return () => clearInterval(interval);
    } catch (err) {
      setError('Failed to parse time data. Please try again.');
      console.error('Countdown error:', err);
      setLoading(false);
    }
  }, [state, navigate]);

  const formatTime = (time) => {
    return time < 10 ? `0${time}` : time;
  };

  const handleStartAssessment = () => {
    navigate("/NIHSS1B", { state });
  };

  const handleBackToList = () => {
    navigate("/"); // Or whatever your patient list route is
  };

  if (loading) return <div className="loading">Loading countdown...</div>;
  if (error) return <div className="error">{error}</div>;
  if (!state) return <div className="error">No patient data available</div>;

  return (
    <div className="countdown-container">
      <h1>Next Assessment Countdown</h1>
      
      <div className="patient-info-card">
        <h2>{state.patient.name}</h2>
        <div className="patient-details">
          <p><strong>HN:</strong> {state.patient.hn}</p>
          <p><strong>Age:</strong> {state.patient.age}</p>
          <p><strong>Initial NIHSS:</strong> {state.assessment.score}</p>
          <p><strong>rtPA Dose:</strong> {state.rtpa.dose} mg</p>
        </div>
      </div>

      {assessmentComplete ? (
        <div className="assessment-complete">
          <h2>Assessment Time Reached!</h2>
          <p>Please perform the next NIHSS assessment for the patient.</p>
        </div>
      ) : (
        <>
          <div className="countdown-display">
            <div className="countdown-segment">
              <span className="countdown-value">{formatTime(timeLeft.hours)}</span>
              <span className="countdown-label">Hours</span>
            </div>
            <div className="countdown-segment">
              <span className="countdown-value">{formatTime(timeLeft.minutes)}</span>
              <span className="countdown-label">Minutes</span>
            </div>
            <div className="countdown-segment">
              <span className="countdown-value">{formatTime(timeLeft.seconds)}</span>
              <span className="countdown-label">Seconds</span>
            </div>
          </div>

          <div className="progress-container">
            <div 
              className="progress-bar"
              style={{
                width: `${100 - (timeLeft.totalSeconds / (24 * 3600) * 100)}%`
              }}
            ></div>
          </div>
        </>
      )}

      <div className="time-info">
        <p><strong>rtPA started:</strong> {new Date(state.rtpa.startTime).toLocaleString()}</p>
        <p><strong>Next assessment:</strong> {new Date(state.assessment.nextAssessmentTime).toLocaleString()}</p>
      </div>

      <div className="action-buttons">
        <button 
          className="primary-btn" 
          onClick={handleStartAssessment}
        >
          Start Assessment now
        </button>
        <button 
          className="secondary-btn" 
          onClick={handleBackToList}
        >
          Back to Patient List
        </button>
      </div>
    </div>
  );
}

export default Countdown;