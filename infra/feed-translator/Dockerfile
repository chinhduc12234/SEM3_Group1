FROM python:3.12-slim AS model
ADD --checksum=sha256:ebd51b7189b13eccb9238a5777de1d343008c4c05284a8b89610242364433953 https://data.argosopentech.com/argospm/v1/translate-vi_en-1_9.argosmodel /tmp/vi-en.zip
RUN python -c "from zipfile import ZipFile; z = ZipFile('/tmp/vi-en.zip'); z.extractall('/opt', [name for name in z.namelist() if '/stanza/' not in name])"

ADD --checksum=sha256:86957101aa4099aa9a1a7492e41987d938d3cf0fdaf4fb684c0797a9d567dd16 https://argos-net.com/v1/translate-en_vi-1_9.argosmodel /tmp/en-vi.zip
RUN python -c "from zipfile import ZipFile; z = ZipFile('/tmp/en-vi.zip'); z.extractall('/opt', [name for name in z.namelist() if '/stanza/' not in name])"

FROM python:3.12-slim
WORKDIR /app
RUN pip install --no-cache-dir ctranslate2==4.7.1 sentencepiece==0.2.1
COPY --from=model /opt/translate-vi_en-1_9 /opt/vi-en
COPY --from=model /opt/translate-en_vi-1_9 /opt/en-vi
COPY server.py .
USER 65534:65534
CMD ["python", "-u", "server.py"]
