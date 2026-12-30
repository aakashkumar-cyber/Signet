# Deploy to Google Cloud Run

Project: `reflected-flux-518607-a3` · Region example: `asia-south1` (Mumbai). Run these in Cloud Shell
(https://shell.cloud.google.com) or any machine with `gcloud` logged in as a project Owner/Editor.

```bash
PROJECT=reflected-flux-518607-a3
REGION=asia-south1
gcloud config set project $PROJECT

# 1. APIs
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
  secretmanager.googleapis.com storage.googleapis.com

# 2. Secrets (service-account key + HR dashboard password)
gcloud secrets create sa-key --data-file=reflected-flux-518607-a3-882ccd0983b4.json   # run where the key file is
printf '%s' 'CHOOSE-A-STRONG-PASSWORD' | gcloud secrets create admin-password --data-file=-

# 3. Bucket for data.json (employees + saved standard)
gcloud storage buckets create gs://$PROJECT-sigdata --location=$REGION

# 4. Runtime identity for Cloud Run (NOT the signature-bot key; just needs secret + bucket access)
gcloud iam service-accounts create sig-runner
RUNNER=sig-runner@$PROJECT.iam.gserviceaccount.com
gcloud secrets add-iam-policy-binding sa-key --member=serviceAccount:$RUNNER --role=roles/secretmanager.secretAccessor
gcloud secrets add-iam-policy-binding admin-password --member=serviceAccount:$RUNNER --role=roles/secretmanager.secretAccessor
gcloud storage buckets add-iam-policy-binding gs://$PROJECT-sigdata --member=serviceAccount:$RUNNER --role=roles/storage.objectAdmin

# 5. Deploy from this folder (single instance: data lives in one file)
gcloud run deploy signet --source . --region $REGION --service-account $RUNNER \
  --max-instances=1 --allow-unauthenticated \
  --set-env-vars=ALLOWED_DOMAIN=idcubesystems.com,DATA_DIR=/data,GOOGLE_SERVICE_ACCOUNT_FILE=/secrets/sa.json \
  --set-secrets=ADMIN_PASSWORD=admin-password:latest,/secrets/sa.json=sa-key:latest \
  --add-volume=name=data,type=cloud-storage,bucket=$PROJECT-sigdata \
  --add-volume-mount=volume=data,mount-path=/data
```

`gcloud run deploy` prints the service URL (`https://signet-xxxx.a.run.app`). Open it and log in with any username
and the password from step 2.

Notes
- The page is public at that URL but every request needs the HR password (HTTP Basic over HTTPS).
  For stronger control ask IT to put Identity-Aware Proxy in front, or deploy without `--allow-unauthenticated`.
- First load: copy employees in with **Import CSV** (data starts empty in the bucket, the app seeds the 14 defaults).
- Redeploy after code changes with the same `gcloud run deploy` command.
- Delete the key file from laptops once it is in Secret Manager; rotate it periodically.
