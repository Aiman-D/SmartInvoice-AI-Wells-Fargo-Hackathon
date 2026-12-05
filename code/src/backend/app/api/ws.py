import asyncio
import random
from datetime import datetime, timezone
from typing import List, Dict, Any
from fastapi import APIRouter, WebSocket, WebSocketDisconnect

router = APIRouter(tags=["WebSocket Live Feed (Optional Module)"])

SAMPLE_LIVE_EVENTS = [
    ("critical", "Wire held (score 92)", "CUST-58120: $22,400 wire to new payee from first-seen device; outbound payments frozen"),
    ("high", "Card testing burst", "14 authorisations under $2 in 10 min on card *4471 at MCC 5815; CNP declined"),
    ("medium", "Step-up sent", "CUST-20931: $3,150 P2P to new payee is 6.2x baseline; OTP challenge issued"),
    ("success", "Customer confirmed genuine", "CUST-77104 passed call-back; payment released and alert labelled false positive"),
    ("high", "Mule pattern", "Account opened 12 days ago moved 88% of 9 inbound credits out within 6h"),
    ("info", "Watchlist sync", "Consortium beneficiary watchlist refreshed: 312 new entries, 0 matches on open payments"),
    ("success", "Recall succeeded", "Correspondent bank confirmed recall of $18,000 for case FC-2211"),
]


class ConnectionManager:
    def __init__(self):
        self.active: List[WebSocket] = []

    async def connect(self, ws: WebSocket):
        await ws.accept()
        self.active.append(ws)
        await ws.send_json({
            "type": "system",
            "severity": "info",
            "title": "Live Stream Connected",
            "message": f"Subscribed to real-time event bus ({len(self.active)} active listener(s)).",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        })

    def disconnect(self, ws: WebSocket):
        if ws in self.active:
            self.active.remove(ws)

    async def broadcast(self, event: Dict[str, Any]):
        dead = []
        for ws in list(self.active):
            try:
                await ws.send_json(event)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.disconnect(ws)


ws_manager = ConnectionManager()


@router.websocket("/ws/live")
async def websocket_live(websocket: WebSocket):
    await ws_manager.connect(websocket)
    try:
        while True:
            msg = await websocket.receive_text()
            if msg == "ping":
                await websocket.send_json({"type": "pong", "timestamp": datetime.now(timezone.utc).isoformat()})
            elif msg == "simulate":
                sev, title, text = random.choice(SAMPLE_LIVE_EVENTS)
                await ws_manager.broadcast({
                    "type": "event",
                    "severity": sev,
                    "title": title,
                    "message": text,
                    "timestamp": datetime.now(timezone.utc).isoformat(),
                })
    except WebSocketDisconnect:
        ws_manager.disconnect(websocket)


@router.post("/api/ws/simulate")
async def simulate_burst(count: int = 3):
    """Pushes N simulated live events over WebSockets — awesome during a live pitch!"""
    emitted = []
    for _ in range(max(1, min(count, 10))):
        sev, title, text = random.choice(SAMPLE_LIVE_EVENTS)
        evt = {
            "type": "event",
            "severity": sev,
            "title": title,
            "message": text,
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        await ws_manager.broadcast(evt)
        emitted.append(evt)
        await asyncio.sleep(0.15)
    return {"broadcasted": len(emitted), "listeners": len(ws_manager.active), "events": emitted}
