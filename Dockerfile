FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . .

EXPOSE 7860

# --preload: the app (and its sign-in key) is loaded once and shared by both workers.
# --threads: a long run does not hold up pages and quick requests on the same worker.
CMD ["gunicorn", "--bind", "0.0.0.0:7860", "--workers", "2", "--threads", "4", "--preload", "--timeout", "120", "app:app"]
