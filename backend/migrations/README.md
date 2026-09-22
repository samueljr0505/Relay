# Superseded

These hand-written `.sql` files predate Alembic and are kept only as history.
**Do not run them.** They were applied by hand, which is how the database drifted
out of sync with the models.

The schema is now owned by Alembic. From `backend/`:

```bash
alembic upgrade head            # bring a database up to date
alembic revision --autogenerate -m "what changed"
alembic current                 # which revision this database is on
```
