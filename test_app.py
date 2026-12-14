# Prueba de tickets y espera entre comidas, sin tocar el comedero: python test_app.py
import os, tempfile
os.environ.update(DATA_DIR=tempfile.mkdtemp(), FAKE_PETKIT="1", COOLDOWN_HOURS="3", TICKETS_PER_WEEK="2")
import app
mon = 1765778400  # lunes 15 dic 2025, 00:00 hora de CDMX
add = lambda ts: app.db.execute("insert into feeds(friend,ts,week) values('publico',?,?)", (ts, app.week_of(ts)))
assert app.can_feed(mon) is None
add(mon)
assert "comió hace poco" in app.can_feed(mon + 3600)       # espera entre comidas
assert app.can_feed(mon + 4 * 3600) is None
add(mon + 5 * 3600)
assert "boletos" in app.can_feed(mon + 10 * 3600)          # límite semanal
assert app.can_feed(mon + 7 * 86400) is None                # el lunes siguiente se renuevan
assert app.week_of(mon - 60) != app.week_of(mon)            # domingo 23:59 es otra semana
print("ok")
