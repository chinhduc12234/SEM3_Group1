FROM python:3.12-slim AS model
ADD --checksum=sha256:ebd51b7189b13eccb9238a5777de1d343008c4c05284a8b89610242364433953 https://data.argosopentech.com/argospm/v1/translate-vi_en-1_9.argosmodel /tmp/vi-en.zip
RUN python -c "from zipfile import ZipFile; z = ZipFile('/tmp/vi-en.zip'); z.extractall('/opt', [name for name in z.namelist() if '/stanza/' not in name])"

FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir ctranslate2==4.7.1 sentencepiece==0.2.1
COPY --from=model /opt/translate-vi_en-1_9 /opt/vi-en
COPY server.py .
USER 65534:65534
CMD ["python", "-u", "server.py"]
