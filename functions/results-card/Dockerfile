# The official AWS Lambda base image: Node.js runtime + Runtime Interface Emulator,
# which serves the Lambda invoke API on port 8080. The same index.mjs deploys to AWS Lambda as is.
FROM public.ecr.aws/lambda/nodejs:22
COPY index.mjs ${LAMBDA_TASK_ROOT}/
CMD ["index.handler"]
