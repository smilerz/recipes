from io import BytesIO

import pytest
from PIL import Image

from cookbook.helper.image_processing import (rescale_image_gif, rescale_image_jpeg, rescale_image_png, rescale_image_webp,
                                              strip_image_meta)


def jpeg_with_orientation_6(width=100, height=50):
    img = Image.new('RGB', (width, height), (255, 0, 0))
    exif = Image.Exif()
    exif[0x0112] = 6  # rotate 90 degrees clockwise to display
    buffer = BytesIO()
    img.save(buffer, 'JPEG', exif=exif)
    buffer.seek(0)
    return buffer


def test_resized_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(rescale_image_jpeg(jpeg_with_orientation_6(100, 50), base_width=50))
    # 100x50 landscape rotated upright is 50x100 portrait
    assert result.size[1] > result.size[0]


def test_stripped_jpeg_with_exif_orientation_6_comes_out_rotated():
    result = Image.open(strip_image_meta(jpeg_with_orientation_6(100, 50), 'JPEG'))
    assert result.size == (50, 100)


def test_stripped_jpeg_keeps_its_pixels():
    buffer = BytesIO()
    Image.new('RGB', (8, 8), (10, 200, 30)).save(buffer, 'JPEG', quality=100)
    buffer.seek(0)

    result = Image.open(strip_image_meta(buffer, 'JPEG')).convert('RGB')

    r, g, b = result.getpixel((4, 4))
    assert abs(r - 10) < 6 and abs(g - 200) < 6 and abs(b - 30) < 6


def _image_file(image, file_format, **save_args):
    buffer = BytesIO()
    image.save(buffer, file_format, **save_args)
    buffer.seek(0)
    return buffer


@pytest.mark.parametrize('rescale, file_format', [
    (rescale_image_jpeg, 'JPEG'), (rescale_image_png, 'PNG'), (rescale_image_webp, 'WEBP'), (rescale_image_gif, 'GIF')])
def test_an_image_narrower_than_the_target_width_is_not_scaled_up(rescale, file_format):
    result = Image.open(rescale(_image_file(Image.new('RGB', (800, 400), (10, 200, 30)), file_format)))

    assert result.size == (800, 400)


def test_a_stripped_palette_png_keeps_its_colours():
    image = Image.new('P', (4, 4), 0)
    image.putpalette([200, 10, 10] + [0, 0, 0] * 255)

    result = Image.open(strip_image_meta(_image_file(image, 'PNG'), 'PNG')).convert('RGB')

    assert result.getpixel((0, 0)) == (200, 10, 10)


@pytest.mark.parametrize('file_format', ['JPEG', 'PNG'])
def test_a_stripped_image_keeps_its_colour_profile(file_format):
    profile = b'\x00' * 128 + b'colour profile bytes'
    result = Image.open(strip_image_meta(_image_file(Image.new('RGB', (8, 8), (10, 200, 30)), file_format, icc_profile=profile), file_format))

    assert result.info.get('icc_profile') == profile


def test_a_stripped_jpeg_keeps_no_exif():
    result = Image.open(strip_image_meta(jpeg_with_orientation_6(100, 50), 'JPEG'))

    assert 0x0112 not in result.getexif()


def test_a_rescaled_png_is_saved_optimized():
    source = Image.effect_noise((1500, 800), 20).convert('RGB')
    resized = Image.open(_image_file(source, 'PNG')).resize((1020, 544), Image.LANCZOS)

    result = rescale_image_png(_image_file(source, 'PNG'))

    assert len(result.getvalue()) < len(_image_file(resized, 'PNG').getvalue())
