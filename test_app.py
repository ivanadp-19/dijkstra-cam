# Prueba de boletos y espera entre comidas, sin tocar el comedero: python test_app.py
import os, tempfile
os.environ.update(DATA_DIR=tempfile.mkdtemp(), FAKE_PETKIT="1", COOLDOWN_HOURS="3", TICKETS_PER_DAY="2", TZ="America/Mexico_City")
import app
mon = 1765778400  # lunes 15 dic 2025, 00:00 hora de CDMX
add = lambda ts: app.db.execute("insert into feeds(friend,ts,week) values('publico',?,?)", (ts, app.week_of(ts)))
assert app.day_start(mon + 5 * 3600) == mon
assert app.can_feed(mon) is None
add(mon)
assert "Próximo show" in app.can_feed(mon + 3600)       # espera entre comidas
assert app.can_feed(mon + 4 * 3600) is None
add(mon + 5 * 3600)
assert "boletos" in app.can_feed(mon + 10 * 3600)      # límite del día
assert app.can_feed(mon + 86400) is None                # a medianoche se renuevan
add(mon + 86400 - 60)                                   # 23:59 cuenta para ese día, no para el siguiente
assert app.used(mon + 86400 + 60) == 0
print("ok")
