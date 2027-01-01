import os
from io import BytesIO

from PIL import Image, ImageOps


def _scaled_down(img, base_width):
    """the image at base_width, or as it is when it is not wider (a small image is never scaled up)"""
    if img.size[0] <= base_width:
        return img
    height = int(float(img.size[1]) * (base_width / float(img.size[0])))
    return img.resize((base_width, height), Image.LANCZOS)


def rescale_image_jpeg(image_object, base_width=1020):
    img = Image.open(image_object)
    icc_profile = img.info.get('icc_profile')  # remember color profile to not mess up colors
    # a JPEG can be decoded at 1/2, 1/4 or 1/8 of its size, which is plenty when it is scaled down to base_width anyway (a 48 MP photo then never exists in memory)
    img.draft(img.mode, (base_width, 1))
    img = ImageOps.exif_transpose(img)  # the orientation tag is dropped on save, so the pixels have to be turned
    img = _scaled_down(img, base_width)
    img_bytes = BytesIO()
    img.save(img_bytes, 'JPEG', quality=90, optimize=True, icc_profile=icc_profile)

    return img_bytes


def rescale_image_png(image_object, base_width=1020):
    img = _scaled_down(ImageOps.exif_transpose(Image.open(image_object)), base_width)

    im_io = BytesIO()
    img.save(im_io, 'PNG', optimize=True)
    return im_io


def rescale_image_webp(image_object, base_width=1020):
    img = _scaled_down(ImageOps.exif_transpose(Image.open(image_object)), base_width)

    im_io = BytesIO()
    img.save(im_io, 'WEBP', quality=90)
    return im_io


def rescale_image_gif(image_object, base_width=1020):
    image_object = Image.open(image_object)
    im_io = BytesIO()

    if getattr(image_object, "is_animated", False):
        image_object.save(im_io, 'GIF', save_all=True)
    else:
        if image_object.size[0] > base_width:
            hsize = int(float(image_object.size[1]) * (base_width / float(image_object.size[0])))
            image_object = image_object.convert('RGBA').resize((base_width, hsize), Image.LANCZOS).convert('P', dither=Image.NONE)
        image_object.save(im_io, 'GIF')
    return im_io


def get_filetype(name):
    try:
        return os.path.splitext(name)[1]
    except Exception:
        return '.jpeg'


def is_file_type_allowed(filename, image_only=False):
    is_file_allowed = False
    allowed_file_types = ['.pdf', '.docx', '.xlsx', '.css', '.mp4', '.mov']
    allowed_image_types = ['.png', '.jpg', '.jpeg', '.gif', '.webp']
    check_list = allowed_image_types
    if not image_only:
        check_list += allowed_file_types

    for file_type in check_list:
        if filename.lower().endswith(file_type):
            is_file_allowed = True

    return is_file_allowed


def strip_image_meta(image_object, file_format):
    image_object = Image.open(image_object)

    if file_format == 'GIF':
        im_io = BytesIO()
        if getattr(image_object, "is_animated", False):
            image_object.save(im_io, file_format, save_all=True)
        else:
            image_object.save(im_io, file_format)
        return im_io

    image_object = ImageOps.exif_transpose(image_object)
    # saving writes no EXIF unless it is passed; the colour profile is kept so the colours do not change
    save_args = {}
    if image_object.info.get('icc_profile'):
        save_args['icc_profile'] = image_object.info['icc_profile']
    if file_format == 'JPEG':
        save_args['quality'] = 90

    im_io = BytesIO()
    image_object.save(im_io, file_format, **save_args)
    return im_io


# TODO this whole file needs proper documentation, refactoring, and testing
# TODO also add env variable to define which images sizes should be compressed
# filetype argument can not be optional, otherwise this function will treat all images as if they were a jpeg
# Because it's no longer optional, no reason to return it
# What an upload may hold before it is refused, so that a small file cannot ask for a huge amount of memory when it is decoded.
# A JPEG is rescaled while it is decoded (see rescale_image_jpeg), so the phones' 24 MP default and 48/50 MP modes are all fine.
# The other formats are decoded whole: 64 megapixels in RGB are about 190 MB.
MAX_JPEG_PIXELS = 100_000_000
MAX_IMAGE_PIXELS = 64_000_000


def handle_image(request, image_object, filetype):
    # the format is what the file really is, not what its name claims
    try:
        with Image.open(image_object) as img:
            actual = img.format
            pixels = img.width * img.height
        if pixels > (MAX_JPEG_PIXELS if actual == 'JPEG' else MAX_IMAGE_PIXELS):
            return None
        image_object.seek(0)
        Image.open(image_object).verify()
        with Image.open(image_object):
            pass
        image_object.seek(0)
    except Exception:
        return None

    file_format = actual if actual in ('JPEG', 'PNG', 'WEBP', 'GIF') else None

    if not file_format:
        return image_object

    # a JPEG too large for the unscaled path is rescaled however small its file is
    if (image_object.size / 1000) > 500 or (file_format == 'JPEG' and pixels > MAX_IMAGE_PIXELS):  # if larger than 500 kb compress
        if file_format == 'JPEG':
            return rescale_image_jpeg(image_object)
        elif file_format == 'PNG':
            return rescale_image_png(image_object)
        elif file_format == 'WEBP':
            return rescale_image_webp(image_object)
        elif file_format == 'GIF':
            return rescale_image_gif(image_object)

    return strip_image_meta(image_object, file_format)


def get_primary_recipe_image(recipe):
    """Return the primary RecipeImage for a recipe, or None (pattern-014).

    Determinism: the first image by (order, pk) that is_primary; if none is
    flagged primary, fall back to the first image overall by (order, pk).
    Iterates ``recipe.images.all()`` in Python so callers that
    ``prefetch_related('images')`` avoid an N+1 query.
    """
    images = sorted(recipe.images.all(), key=lambda i: (i.order, i.pk))
    if not images:
        return None
    return next((i for i in images if i.is_primary), images[0])


def set_primary_recipe_image(recipe, file, request=None, created_by=None):
    """Create a RecipeImage for a recipe (pattern-014: replaces writing the
    legacy Recipe.image column). The first image on a recipe is marked primary.

    :param recipe: Recipe instance the image belongs to
    :param file: an ImageField-compatible value (File/ImageFieldFile/path str)
    :param request: optional request, used to fall back for created_by
    :param created_by: optional explicit creator; defaults to
        recipe.created_by, then request.user
    :return: the created RecipeImage
    """
    # local import to avoid any import-cycle with cookbook.models
    from cookbook.models import RecipeImage

    creator = created_by or getattr(recipe, 'created_by', None)
    if creator is None and request is not None:
        creator = getattr(request, 'user', None)

    has_images = RecipeImage.objects.filter(recipe=recipe).exists()

    return RecipeImage.objects.create(
        recipe=recipe,
        file=file,
        is_primary=not has_images,
        order=0,
        space=recipe.space,
        created_by=creator,
    )
