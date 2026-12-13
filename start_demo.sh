#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

echo "============================================================"
echo "  Veillance - Lancement de la démonstration 100% Edge"
echo "============================================================"
echo

VENV_DIR=".venv"
PYTHON_BIN="$VENV_DIR/bin/python"

# 1. Créer .venv automatiquement si absent
if [ ! -x "$PYTHON_BIN" ]; then
    echo "Création de l'environnement virtuel Python (.venv)..."
    python3 -m venv "$VENV_DIR"
fi

# 2. Vérifier les dépendances critiques et les installer si besoin
if ! "$PYTHON_BIN" -c "import fastapi, uvicorn, websockets, numpy, sklearn, joblib" >/dev/null 2>&1; then
    echo "Installation des dépendances Python depuis ressource/requirements.txt..."
    "$PYTHON_BIN" -m pip install --upgrade pip
    "$PYTHON_BIN" -m pip install -r ressource/requirements.txt
fi

open_browser() {
    local url="$1"
    if [ -n "${DISPLAY:-}${WAYLAND_DISPLAY:-}" ] && command -v xdg-open >/dev/null 2>&1; then
        xdg-open "$url" >/dev/null 2>&1 &
    fi
}

# 3. Vérifier si le serveur tourne déjà sur le port 8000
if "$PYTHON_BIN" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=1)" >/dev/null 2>&1; then
    echo "Serveur déjà actif sur http://127.0.0.1:8000/ — ouverture du navigateur..."
    open_browser "http://127.0.0.1:8000/"
    exit 0
fi

echo "Démarrage du serveur Edge sur http://127.0.0.1:8000/ ..."
echo "(Appuyez sur Ctrl+C pour arrêter proprement le serveur.)"
echo

# 4. Ouvrir le navigateur dès que le serveur répond
(
    for _ in $(seq 1 30); do
        if "$PYTHON_BIN" -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/api/health', timeout=1)" >/dev/null 2>&1; then
            open_browser "http://127.0.0.1:8000/"
            exit 0
        fi
        sleep 0.5
    done
) &

exec "$PYTHON_BIN" -m src.api.server
