from fastapi import FastAPI

app = FastAPI(
    title="PeopleCore Payroll Service",
    description="Payroll calculation and workforce processing service",
    version="1.0.0"
)

@app.get("/health")
def health():
    return {
        "success": True,
        "service": "peoplecore-payroll",
        "status": "healthy"
    }
