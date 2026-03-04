from fastapi import FastAPI, WebSocket, WebSocketDisconnect, Depends, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy.orm import Session
from typing import Dict, List
from datetime import datetime
import json
import uuid

from .database import engine, get_db, Base
from .models import User, LocationHistory

# Create database tables
Base.metadata.create_all(bind=engine)

app = FastAPI(title="TrackMate - Live Location Tracker")

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

import os

# Get absolute path to the frontend directory
BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
FRONTEND_DIR = os.path.join(BASE_DIR, "frontend")

# Mount static files (frontend)
app.mount("/static", StaticFiles(directory=FRONTEND_DIR), name="static")


# WebSocket connection manager
class ConnectionManager:
    def __init__(self):
        # Tracker connections: user_id -> WebSocket
        self.tracker_connections: Dict[str, WebSocket] = {}
        # Dashboard connections (viewers)
        self.dashboard_connections: List[WebSocket] = []

    async def connect_tracker(self, websocket: WebSocket, user_id: str):
        await websocket.accept()
        self.tracker_connections[user_id] = websocket

    async def connect_dashboard(self, websocket: WebSocket):
        await websocket.accept()
        self.dashboard_connections.append(websocket)

    def disconnect_tracker(self, user_id: str):
        if user_id in self.tracker_connections:
            del self.tracker_connections[user_id]

    def disconnect_dashboard(self, websocket: WebSocket):
        if websocket in self.dashboard_connections:
            self.dashboard_connections.remove(websocket)

    async def broadcast_to_dashboards(self, message: dict):
        """Send location update to all dashboard viewers"""
        disconnected = []
        for connection in self.dashboard_connections:
            try:
                await connection.send_json(message)
            except:
                disconnected.append(connection)
        
        # Clean up disconnected clients
        for conn in disconnected:
            self.disconnect_dashboard(conn)

    async def send_active_users(self, websocket: WebSocket, db: Session):
        """Send list of active users to new dashboard connection"""
        users = db.query(User).filter(User.is_active == True).all()
        active_trackers = []
        
        for user in users:
            # Get latest location
            latest_loc = db.query(LocationHistory).filter(
                LocationHistory.user_id == user.id
            ).order_by(LocationHistory.timestamp.desc()).first()
            
            user_data = {
                "id": user.id,
                "name": user.name,
                "is_online": user.id in self.tracker_connections
            }
            
            if latest_loc:
                user_data["latitude"] = latest_loc.latitude
                user_data["longitude"] = latest_loc.longitude
                user_data["speed"] = latest_loc.speed
                user_data["activity_type"] = latest_loc.activity_type
                user_data["last_update"] = latest_loc.timestamp.isoformat()
            
            user_data["email"] = user.email
            user_data["phone"] = user.phone
            
            active_trackers.append(user_data)
        
        await websocket.send_json({
            "type": "init",
            "users": active_trackers
        })


manager = ConnectionManager()


# REST API Endpoints
@app.get("/")
async def serve_dashboard():
    return FileResponse(os.path.join(FRONTEND_DIR, "index.html"))


@app.get("/track.html")
async def serve_tracker():
    return FileResponse(os.path.join(FRONTEND_DIR, "track.html"))


@app.get("/track/{user_id}")
async def serve_tracker_with_id(user_id: str):
    return FileResponse(os.path.join(FRONTEND_DIR, "track.html"))


@app.post("/api/users")
async def create_user(name: str, email: str = None, phone: str = None, db: Session = Depends(get_db)):
    """Create a new trackable user"""
    user = User(name=name, email=email, phone=phone)
    db.add(user)
    db.commit()
    db.refresh(user)
    return {"id": user.id, "name": user.name, "track_url": f"/track/{user.id}"}


@app.get("/api/users")
async def get_users(db: Session = Depends(get_db)):
    """Get all users"""
    users = db.query(User).all()
    return [{"id": u.id, "name": u.name, "email": u.email, "phone": u.phone, "is_active": u.is_active} for u in users]


@app.get("/api/users/{user_id}/locations")
async def get_user_locations(user_id: str, limit: int = 100, db: Session = Depends(get_db)):
    """Get location history for a user"""
    locations = db.query(LocationHistory).filter(
        LocationHistory.user_id == user_id
    ).order_by(LocationHistory.timestamp.desc()).limit(limit).all()
    
    return [{
        "latitude": loc.latitude,
        "longitude": loc.longitude,
        "accuracy": loc.accuracy,
        "speed": loc.speed,
        "activity_type": loc.activity_type,
        "timestamp": loc.timestamp.isoformat()
    } for loc in locations]


# WebSocket Endpoints
@app.websocket("/ws/track/{user_id}")
async def websocket_tracker(websocket: WebSocket, user_id: str, db: Session = Depends(get_db)):
    """WebSocket endpoint for mobile devices sending location"""
    await manager.connect_tracker(websocket, user_id)
    
    # Check if user exists, create if not
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        user = User(id=user_id, name=f"User-{user_id[:8]}")
        db.add(user)
        db.commit()
    
    # Notify dashboards that user came online
    await manager.broadcast_to_dashboards({
        "type": "user_online",
        "user_id": user_id,
        "name": user.name,
        "email": user.email,
        "phone": user.phone
    })
    
    try:
        while True:
            data = await websocket.receive_json()
            
            if data.get("type") == "location":
                # Save location to database
                location = LocationHistory(
                    user_id=user_id,
                    latitude=data["latitude"],
                    longitude=data["longitude"],
                    accuracy=data.get("accuracy"),
                    speed=data.get("speed"),
                    activity_type=data.get("activity_type")
                )
                db.add(location)
                db.commit()
                
                # Broadcast to all dashboards
                await manager.broadcast_to_dashboards({
                    "type": "location_update",
                    "user_id": user_id,
                    "name": user.name,
                    "email": user.email,
                    "phone": user.phone,
                    "latitude": data["latitude"],
                    "longitude": data["longitude"],
                    "accuracy": data.get("accuracy"),
                    "speed": data.get("speed"),
                    "activity_type": data.get("activity_type"),
                    "timestamp": datetime.utcnow().isoformat()
                })
            
            elif data.get("type") == "set_identity":
                if "name" in data:
                    user.name = data["name"]
                if "email" in data:
                    user.email = data["email"]
                if "phone" in data:
                    user.phone = data["phone"]
                
                db.commit()
                
                await manager.broadcast_to_dashboards({
                    "type": "user_updated",
                    "user_id": user_id,
                    "name": user.name,
                    "email": user.email,
                    "phone": user.phone
                })
    
    except WebSocketDisconnect:
        manager.disconnect_tracker(user_id)
        await manager.broadcast_to_dashboards({
            "type": "user_offline",
            "user_id": user_id
        })


@app.websocket("/ws/dashboard")
async def websocket_dashboard(websocket: WebSocket, db: Session = Depends(get_db)):
    """WebSocket endpoint for dashboard viewers"""
    await manager.connect_dashboard(websocket)
    
    # Send current state to new dashboard
    await manager.send_active_users(websocket, db)
    
    try:
        while True:
            # Keep connection alive, handle any dashboard commands
            data = await websocket.receive_text()
    except WebSocketDisconnect:
        manager.disconnect_dashboard(websocket)


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
