import sqlite3

def upgrade_db():
    conn = sqlite3.connect('trackmate.db')
    cursor = conn.cursor()
    
    try:
        # Add columns to users table
        try:
            cursor.execute("ALTER TABLE users ADD COLUMN email VARCHAR")
            print("Added email column to users")
        except sqlite3.OperationalError:
            print("email column already exists")
            
        try:
            cursor.execute("ALTER TABLE users ADD COLUMN phone VARCHAR")
            print("Added phone column to users")
        except sqlite3.OperationalError:
            print("phone column already exists")

        # Add columns to location_history table
        try:
            cursor.execute("ALTER TABLE location_history ADD COLUMN speed FLOAT")
            print("Added speed column to location_history")
        except sqlite3.OperationalError:
            print("speed column already exists")
            
        try:
            cursor.execute("ALTER TABLE location_history ADD COLUMN activity_type VARCHAR")
            print("Added activity_type column to location_history")
        except sqlite3.OperationalError:
            print("activity_type column already exists")

        conn.commit()
        print("Database upgrade completed successfully")
        
    except Exception as e:
        print(f"Error upgrading database: {e}")
        conn.rollback()
    finally:
        conn.close()

if __name__ == "__main__":
    upgrade_db()
