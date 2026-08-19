#!/usr/bin/env bash

set -e

dir=$1
out=$2

echo "// auto-generated" > $out
# sort explicitly in byte order instead, so that generated file is the same
# everywhere: case-sensitive, uppercase before lowercase.
for file in $(printf '%s\n' $dir/*.ts | LC_ALL=C sort); do
    relpath=$(realpath -s --relative-to=$(dirname $out) $file)
    echo "import \"./${relpath%.*}\";" >> $out
done

prettier --write $out
