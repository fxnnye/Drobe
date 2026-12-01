# Prüfung vor dem Commit

Einmal je Rechner einschalten (im Ordner des Projekts):

    git config core.hooksPath .githooks

Danach prüft jeder `git commit` Versionsnummer, Zugangsschlüssel, Konfliktreste und alle Tests (Chrome muss installiert sein, dauert etwa eine Minute).
