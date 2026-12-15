.PHONY: logs reset-and-setup


DOCKER_VERSION := $(shell docker --version 2>/dev/null)

docker_config_file ?= docker-compose.local.yaml
compose = docker compose -f docker-compose.yaml -f $(docker_config_file)

all:
ifndef DOCKER_VERSION
    $(error "command docker is not available, please install Docker")
endif

install:
	pipenv install --categories "packages dev-packages docs"

re-build:
	$(compose) build --no-cache

build:
	$(compose) build

pull:
	$(compose) pull

up:
	$(compose) up -d --wait

build-up-live:
	$(compose) up --build

down:
	$(compose) down

teardown:
	$(compose) down -v

#TODO: remove alias load-dummy-data
load-fixtures load-dummy-data:
	$(compose) exec backend bash -c "python manage.py load_fixtures$(if $(path), --path $(path),)"

list:
	$(compose) ps

logs:
	$(compose) logs

checkmigration:
	$(compose) exec backend bash -c "python manage.py makemigrations --check --dry-run"

makemigrations:
	$(compose) exec backend bash -c "python manage.py makemigrations"

migrate:
	$(compose) exec backend bash -c "python manage.py migrate"

test:
	$(compose) exec backend bash -c "python manage.py test $(path) --settings=config.settings.test --keepdb --parallel --shuffle"

test-no-keep:
	$(compose) exec backend bash -c "python manage.py test $(path) --settings=config.settings.test --parallel --shuffle"


test-coverage:
	$(compose) exec backend bash -c "coverage run manage.py test --settings=config.settings.test --keepdb --parallel --shuffle"
	$(compose) exec backend bash -c "coverage combine || true; coverage xml"
	$(compose) cp backend:/app/coverage.xml coverage.xml

dump-db:
	$(compose) exec db sh -c "pg_dump -U postgres -Fc care > /tmp/care_db.dump"
	$(compose) cp db:/tmp/care_db.dump care_db.dump

load-db:
	$(compose) cp care_db.dump db:/tmp/care_db.dump
	$(compose) exec db sh -c "pg_restore -U postgres --clean --if-exists -d care /tmp/care_db.dump"

reset-db:
	$(compose) exec db sh -c "dropdb -U postgres care -f"
	$(compose) exec db sh -c "createdb -U postgres care"

reset-and-setup: reset-db migrate load-fixtures

ruff-all:
	ruff check .

ruff-fix-all:
	ruff check --fix .

ruff:
	ruff check --fix $(shell git diff --name-only --staged | grep -E '\.py$$|\/pyproject.toml$$')

ruff-all-docker:
	docker exec care bash -c "ruff check ."

ruff-docker:
	docker exec care bash -c "ruff check --fix $(shell git diff --name-only --staged | grep -E '\.py$$|\/pyproject.toml$$')"

up-playwright:
	# Dump current DB once
	$(compose) exec db sh -c 'if [ -f /tmp/care_db.before_playwright.dump ]; then echo "before_playwright dump already exists, skipping"; else pg_dump -U postgres -Fc care > /tmp/care_db.before_playwright.dump; fi'

	# If /tmp/test_db exists -> restore; else create blank DB, run migrations+fixtures, then dump
	@if $(compose) exec db sh -c 'test -f /tmp/test_db'; then \
	  echo "Restoring /tmp/test_db"; \
	  $(compose) exec db psql -U postgres -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'care' AND pid <> pg_backend_pid();" || true; \
	  $(compose) exec db pg_restore -U postgres --clean --if-exists -d care /tmp/test_db; \
	else \
	  echo "No /tmp/test_db found, creating blank DB"; \
	  $(compose) exec db psql -U postgres -d postgres -c "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = 'care' AND pid <> pg_backend_pid();" || true; \
	  $(compose) exec db dropdb -U postgres care 2>/dev/null || true; \
	  $(compose) exec db createdb -U postgres care; \
	  echo "Running migrations and fixtures on blank DB"; \
	  $(compose) exec backend bash -c "python manage.py migrate && python manage.py load_fixtures"; \
	  echo "Dumping /tmp/test_db for faster subsequent runs"; \
	  $(compose) exec db sh -c 'pg_dump -U postgres -Fc care > /tmp/test_db'; \
	fi

down-playwright:
	$(compose) exec db sh -c 'if [ -f /tmp/care_db.before_playwright.dump ]; then pg_restore -U postgres --clean --if-exists -d care /tmp/care_db.before_playwright.dump && rm -f /tmp/care_db.before_playwright.dump; else echo "no before_playwright dump to restore"; fi'

%:
	$(compose) exec backend bash -c "python manage.py $*"

.PHONY: frontend
frontend:
	REACT_CARE_API_URL=$${REACT_CARE_API_URL:-http://localhost:9000} REACT_PUBLIC_URL=$${REACT_PUBLIC_URL:-http://localhost:4000} npm --prefix frontend run dev
