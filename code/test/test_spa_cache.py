"""index.html must be revalidated so browsers pick up a new bundle after a redeploy."""
import importlib

from fastapi.testclient import TestClient

from app.core.config import settings


def test_index_html_is_not_cached(tmp_path, monkeypatch):
    (tmp_path / "index.html").write_text("<html>app</html>")
    monkeypatch.setattr(settings, "STATIC_DIR", str(tmp_path))
    import app.main as main
    try:
        main = importlib.reload(main)
        client = TestClient(main.app)
        for path in ("/", "/some/deep/link"):
            r = client.get(path)
            assert r.status_code == 200 and "app" in r.text
            assert r.headers["cache-control"] == "no-cache"
    finally:
        monkeypatch.setattr(settings, "STATIC_DIR", "")
        importlib.reload(main)
