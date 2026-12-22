// Runs inside the practice bank frame, before the bank's own app.js: its API calls go to the
// in-browser bank that the lesson page holds (simulator.js), never to the server.
window.fetch = (url, options) => window.parent.LearnSimulator.bankFetch(url, options);
